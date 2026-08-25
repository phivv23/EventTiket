const { v4: uuidv4 } = require("uuid");
const crypto = require("node:crypto");
const pool = require("../config/database");
const { buildResaleSnapshot } = require("../domain/resale");
const { createHttpError } = require("../utils/httpError");
const launchPolicy = require("../release/launchPolicy");

function resaleOrderCode(id) {
  const digest = crypto.createHash("sha256").update(id).digest();
  const numeric = (digest.readBigUInt64BE(0) % 800000000000000n) + 100000000000000n;
  return `RS-${numeric}`;
}

class MarketplaceService {
  /**
   * List RTT or RTB for secondary resale
   */
  async listAsset(sellerUserId, { assetType = "RTT", assetId, listingPrice }) {
    const numericPrice = Number(listingPrice);
    if (!numericPrice || isNaN(numericPrice) || numericPrice <= 0) {
      throw new Error("Invalid listing price. Price must be a positive number.");
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // Verify seller wallet
      const [sellerWallets] = await connection.query("SELECT address FROM wallets WHERE user_id = ?", [sellerUserId]);
      if (sellerWallets.length === 0) throw new Error("Seller wallet not found");
      const sellerWalletAddress = sellerWallets[0].address;

      let originalPrice, eventId, tokenId;

      if (assetType === "RTT") {
        const [rtts] = await connection.query(
          `SELECT r.*, tc.base_price, e.id as event_id
           FROM rtts r
           JOIN ticket_categories tc ON r.category_id = tc.id
           JOIN events e ON r.event_id = e.id
           WHERE r.id = ? FOR UPDATE`,
          [assetId]
        );
        if (rtts.length === 0) throw new Error("RTT not found");
        const rtt = rtts[0];

        // Check ownership
        if (rtt.owner_wallet.toLowerCase() !== sellerWalletAddress.toLowerCase()) {
          throw new Error("Unauthorized: You do not own this ticket asset");
        }

        if (rtt.status !== "MINTED") throw new Error(`Asset is not eligible for resale (Status: ${rtt.status})`);

        originalPrice = Number(rtt.base_price);
        eventId = rtt.event_id;
        if (!rtt.token_id) throw new Error("Asset has not been confirmed on-chain");
        tokenId = rtt.token_id;
      } else {
        throw new Error("Only RTT resale currently supported");
      }
      launchPolicy.assertResale(eventId);

      // Check event resale policy & Price Cap
      const [policies] = await connection.query(
        "SELECT * FROM event_resale_policies WHERE event_id = ?",
        [eventId]
      );
      if (policies.length === 0) throw new Error("Resale policy not configured for event");
      const policy = policies[0];

      if (!policy.resale_enabled) {
        throw new Error("Resale is disabled for this event");
      }

      const [resaleHistory] = await connection.query(
        `SELECT COUNT(*) resale_count, MAX(created_at) last_resale_at FROM transfers
         WHERE asset_type = 'RTT' AND asset_id = ? AND transfer_type = 'MARKETPLACE_SALE'`,
        [assetId]
      );
      if (Number(resaleHistory[0].resale_count) >= Number(policy.max_resale_count)) throw new Error("Maximum resale count reached");
      if (resaleHistory[0].last_resale_at) {
        const cooldownUntil = new Date(resaleHistory[0].last_resale_at).getTime() + Number(policy.cooldown_hours || 0) * 3600000;
        if (Date.now() < cooldownUntil) throw new Error("Resale cooldown is still active");
      }

      const maxAllowedPrice = originalPrice * Number(policy.max_price_multiplier);
      if (numericPrice > maxAllowedPrice) {
        throw new Error(
          `Listing price (${numericPrice.toLocaleString()} VND) exceeds max price cap of ${maxAllowedPrice.toLocaleString()} VND (${Number(policy.max_price_multiplier)}x)`
        );
      }

      const snapshot = buildResaleSnapshot({
        listingPrice: numericPrice,
        originalPrice,
        maxPriceMultiplier: policy.max_price_multiplier,
        platformFeePercent: policy.platform_fee_percent,
        organizerRoyaltyPercent: policy.organizer_royalty_percent,
      });
      const platformFee = snapshot.platformFeeAmount;
      const listingId = uuidv4();
      const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 19).replace('T', ' ');

      // Insert listing
      await connection.query(
        `INSERT INTO listings (id, asset_type, asset_id, token_id, seller_user_id, event_id, original_price, listing_price, fee_amount, status, pending_action, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_CHAIN', 'LISTING', ?)`,
        [listingId, assetType, assetId, tokenId, sellerUserId, eventId, originalPrice, numericPrice, platformFee, expiresAt]
      );

      await connection.query("UPDATE rtts SET status = 'LISTING_PENDING' WHERE id = ?", [assetId]);
      await connection.query(
        `INSERT INTO outbox_events (id,event_key,aggregate_type,aggregate_id,event_type,payload,status)
         VALUES (UUID(), ?, 'LISTING', ?, 'LIST_MARKETPLACE_ASSET', ?, 'PENDING')`,
        [
          `LIST_MARKETPLACE_ASSET:${listingId}`,
          listingId,
          JSON.stringify({
            listingId, rttId: assetId, sellerAddress: sellerWalletAddress, tokenId,
            listingPrice: numericPrice,
            maxMultiplierBps: Math.round(Number(policy.max_price_multiplier) * 10000),
          }),
        ]
      );

      await connection.commit();
      return { listingId, listingPrice: numericPrice, maxAllowedPrice, feeAmount: platformFee, status: "PENDING_CHAIN" };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Get all active resale listings with optional search, filter & sort
   */
  async getActiveListings({ search, categoryId, minPrice, maxPrice, sortBy } = {}) {
    let query = `
      SELECT l.*, e.name as event_name, e.banner_url, e.start_at, v.name as venue_name,
             u.full_name as seller_name, tc.name as category_name
      FROM listings l
      JOIN events e ON l.event_id = e.id
      LEFT JOIN venues v ON e.venue_id = v.id
      JOIN users u ON l.seller_user_id = u.id
      JOIN rtts r ON l.asset_id = r.id
      JOIN ticket_categories tc ON r.category_id = tc.id
      WHERE l.status = 'ACTIVE' AND (l.expires_at > NOW() OR l.expires_at IS NULL)
    `;
    const params = [];

    if (search && search.trim()) {
      query += ` AND (e.name LIKE ? OR v.name LIKE ?)`;
      params.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    if (categoryId) {
      query += ` AND tc.id = ?`;
      params.push(categoryId);
    }

    if (minPrice && !isNaN(Number(minPrice))) {
      query += ` AND l.listing_price >= ?`;
      params.push(Number(minPrice));
    }

    if (maxPrice && !isNaN(Number(maxPrice))) {
      query += ` AND l.listing_price <= ?`;
      params.push(Number(maxPrice));
    }

    if (sortBy === "price_asc") {
      query += ` ORDER BY l.listing_price ASC`;
    } else if (sortBy === "price_desc") {
      query += ` ORDER BY l.listing_price DESC`;
    } else {
      query += ` ORDER BY l.created_at DESC`;
    }

    const [listings] = await pool.query(query, params);
    return listings;
  }

  /**
   * Buy Resale Ticket
   */
  async buyResaleAsset(buyerUserId, listingId, idempotencyKey) {
    if (!idempotencyKey || String(idempotencyKey).length > 191) {
      throw createHttpError(400, "A valid idempotency key is required", "IDEMPOTENCY_KEY_REQUIRED");
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [existing] = await connection.query(
        "SELECT * FROM resale_orders WHERE buyer_user_id = ? AND idempotency_key = ? FOR UPDATE",
        [buyerUserId, idempotencyKey]
      );
      if (existing.length) {
        await connection.commit();
        return {
          resaleOrderId: existing[0].id,
          orderCode: existing[0].order_code,
          listingId: existing[0].listing_id,
          amount: Number(existing[0].gross_amount),
          currency: existing[0].currency,
          status: existing[0].status,
          expiresAt: existing[0].expires_at,
          idempotent: true,
        };
      }

      const [listings] = await connection.query(
        `SELECT l.*, p.resale_enabled, p.max_price_multiplier, p.platform_fee_percent,
                p.organizer_royalty_percent, r.status rtt_status, r.owner_wallet seller_wallet
         FROM listings l
         JOIN rtts r ON r.id = l.asset_id
         JOIN event_resale_policies p ON p.event_id = l.event_id
         WHERE l.id = ? FOR UPDATE`,
        [listingId]
      );
      if (listings.length === 0) throw new Error("Listing not found");
      const listing = listings[0];
      launchPolicy.assertResale(listing.event_id);

      if (listing.status !== "ACTIVE" || (listing.expires_at && new Date(listing.expires_at).getTime() <= Date.now())) {
        throw new Error("Listing is no longer active");
      }
      if (!Number(listing.resale_enabled)) throw createHttpError(409, "Resale is disabled for this event", "RESALE_DISABLED");
      if (!listing.chain_listing_id) throw createHttpError(409, "Listing is not confirmed on-chain", "LISTING_NOT_CONFIRMED");
      if (listing.seller_user_id === buyerUserId) {
        throw new Error("You cannot purchase your own listing");
      }

      if (listing.rtt_status !== "LISTED") {
        throw new Error("Asset is no longer available for resale purchase");
      }

      // Get buyer wallet
      const [buyerWallets] = await connection.query("SELECT address FROM wallets WHERE user_id = ?", [buyerUserId]);
      if (buyerWallets.length === 0) throw new Error("Buyer wallet not found");
      const buyerWalletAddress = buyerWallets[0].address;

      const snapshot = buildResaleSnapshot({
        listingPrice: listing.listing_price,
        originalPrice: listing.original_price,
        maxPriceMultiplier: listing.max_price_multiplier,
        platformFeePercent: listing.platform_fee_percent,
        organizerRoyaltyPercent: listing.organizer_royalty_percent,
      });
      const resaleOrderId = uuidv4();
      const orderCode = resaleOrderCode(resaleOrderId);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
      await connection.query(
        `INSERT INTO resale_orders
         (id,order_code,idempotency_key,listing_id,event_id,asset_id,buyer_user_id,seller_user_id,
          buyer_wallet,seller_wallet,gross_amount,platform_fee_amount,organizer_royalty_amount,seller_net_amount,
          original_price_snapshot,max_price_multiplier_snapshot,platform_fee_percent_snapshot,
          organizer_royalty_percent_snapshot,currency,status,payout_status,expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VND', 'PAYMENT_PENDING', 'BLOCKED', ?)`,
        [
          resaleOrderId, orderCode, idempotencyKey, listing.id, listing.event_id, listing.asset_id,
          buyerUserId, listing.seller_user_id, buyerWalletAddress, listing.seller_wallet,
          snapshot.grossAmount, snapshot.platformFeeAmount, snapshot.organizerRoyaltyAmount,
          snapshot.sellerNetAmount, snapshot.originalPrice, snapshot.maxPriceMultiplier,
          snapshot.platformFeePercent, snapshot.organizerRoyaltyPercent, expiresAt,
        ]
      );
      const [reserved] = await connection.query(
        `UPDATE listings SET status = 'PENDING_PAYMENT', pending_action = 'SALE', reserved_order_id = ?, reserved_at = NOW(),
         status_version = status_version + 1 WHERE id = ? AND status = 'ACTIVE' AND reserved_order_id IS NULL`,
        [resaleOrderId, listing.id]
      );
      if (!reserved.affectedRows) throw createHttpError(409, "Listing was reserved by another buyer", "LISTING_ALREADY_RESERVED");

      await connection.commit();
      return {
        resaleOrderId,
        orderCode,
        listingId,
        amount: snapshot.grossAmount,
        currency: snapshot.currency,
        status: "PAYMENT_PENDING",
        expiresAt,
        idempotent: false,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Cancel Active Resale Listing
   */
  async cancelListing(sellerUserId, listingId) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [listings] = await connection.query("SELECT * FROM listings WHERE id = ? FOR UPDATE", [listingId]);
      if (listings.length === 0) throw new Error("Listing not found");
      const listing = listings[0];
      launchPolicy.assertResale(listing.event_id);

      if (listing.seller_user_id !== sellerUserId) {
        throw new Error("Unauthorized: You do not own this listing");
      }
      if (listing.status !== "ACTIVE") {
        throw new Error(`Cannot cancel listing with status: ${listing.status}`);
      }

      if (!listing.chain_listing_id) throw createHttpError(409, "Listing is not confirmed on-chain", "LISTING_NOT_CONFIRMED");
      await connection.query("UPDATE listings SET status = 'PENDING_CHAIN', pending_action = 'CANCEL', status_version = status_version + 1 WHERE id = ?", [listingId]);
      await connection.query(
        `INSERT INTO outbox_events (id,event_key,aggregate_type,aggregate_id,event_type,payload,status)
         VALUES (UUID(), ?, 'LISTING', ?, 'CANCEL_MARKETPLACE_LISTING', ?, 'PENDING')`,
        [`CANCEL_MARKETPLACE_LISTING:${listingId}`, listingId, JSON.stringify({ listingId, rttId: listing.asset_id, chainListingId: String(listing.chain_listing_id) })]
      );

      await connection.commit();
      return { success: true, listingId, status: "PENDING_CHAIN", pendingAction: "CANCEL" };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Get Listings created by user
   */
  async getMyListings(userId) {
    const [listings] = await pool.query(
      `SELECT l.*, e.name as event_name, tc.name as category_name
       FROM listings l
       JOIN events e ON l.event_id = e.id
       JOIN rtts r ON l.asset_id = r.id
       JOIN ticket_categories tc ON r.category_id = tc.id
       WHERE l.seller_user_id = ?
       ORDER BY l.created_at DESC`,
      [userId]
    );
    return listings;
  }
}

module.exports = new MarketplaceService();
module.exports.MarketplaceService = MarketplaceService;
module.exports.resaleOrderCode = resaleOrderCode;
