const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");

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
        tokenId = rtt.token_id || 1;
      } else {
        throw new Error("Only RTT resale currently supported");
      }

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

      const maxAllowedPrice = originalPrice * Number(policy.max_price_multiplier);
      if (numericPrice > maxAllowedPrice) {
        throw new Error(
          `Listing price (${numericPrice.toLocaleString()} VND) exceeds max price cap of ${maxAllowedPrice.toLocaleString()} VND (${Number(policy.max_price_multiplier)}x)`
        );
      }

      const platformFee = (numericPrice * Number(policy.platform_fee_percent)) / 100;
      const listingId = "lst-" + uuidv4().slice(0, 8);
      const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 19).replace('T', ' ');

      // Insert listing
      await connection.query(
        `INSERT INTO listings (id, asset_type, asset_id, token_id, seller_user_id, event_id, original_price, listing_price, fee_amount, status, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        [listingId, assetType, assetId, tokenId, sellerUserId, eventId, originalPrice, numericPrice, platformFee, expiresAt]
      );

      // Update RTT status to LISTED
      await connection.query("UPDATE rtts SET status = 'LISTED' WHERE id = ?", [assetId]);

      await connection.commit();
      return { listingId, listingPrice: numericPrice, maxAllowedPrice, feeAmount: platformFee, status: "ACTIVE" };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Get all active resale listings
   */
  async getActiveListings() {
    const [listings] = await pool.query(
      `SELECT l.*, e.name as event_name, e.banner_url, e.start_at, v.name as venue_name,
              u.full_name as seller_name, tc.name as category_name
       FROM listings l
       JOIN events e ON l.event_id = e.id
       LEFT JOIN venues v ON e.venue_id = v.id
       JOIN users u ON l.seller_user_id = u.id
       JOIN rtts r ON l.asset_id = r.id
       JOIN ticket_categories tc ON r.category_id = tc.id
       WHERE l.status = 'ACTIVE' AND (l.expires_at > NOW() OR l.expires_at IS NULL)
       ORDER BY l.created_at DESC`
    );
    return listings;
  }

  /**
   * Buy Resale Ticket
   */
  async buyResaleAsset(buyerUserId, listingId) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [listings] = await connection.query(
        "SELECT * FROM listings WHERE id = ? FOR UPDATE",
        [listingId]
      );
      if (listings.length === 0) throw new Error("Listing not found");
      const listing = listings[0];

      if (listing.status !== "ACTIVE") {
        throw new Error("Listing is no longer active");
      }
      if (listing.seller_user_id === buyerUserId) {
        throw new Error("You cannot purchase your own listing");
      }

      // Check RTT asset state
      const [rtts] = await connection.query("SELECT * FROM rtts WHERE id = ? FOR UPDATE", [listing.asset_id]);
      if (rtts.length === 0 || rtts[0].status !== "LISTED") {
        throw new Error("Asset is no longer available for resale purchase");
      }

      // Get buyer wallet
      const [buyerWallets] = await connection.query("SELECT address FROM wallets WHERE user_id = ?", [buyerUserId]);
      if (buyerWallets.length === 0) throw new Error("Buyer wallet not found");
      const buyerWalletAddress = buyerWallets[0].address;

      // 1. Mark Listing as SOLD
      await connection.query("UPDATE listings SET status = 'SOLD' WHERE id = ?", [listingId]);

      // 2. Transfer RTT to buyer in MySQL
      await connection.query("UPDATE rtts SET owner_wallet = ?, status = 'MINTED' WHERE id = ?", [
        buyerWalletAddress,
        listing.asset_id,
      ]);

      // 3. Record transfer history
      const transferId = "trf-" + uuidv4().slice(0, 8);
      const txHash = "0xrelayer_resale_" + Date.now();
      await connection.query(
        `INSERT INTO transfers (id, asset_type, asset_id, from_user_id, to_user_id, transfer_type, fee_amount, tx_hash)
         VALUES (?, ?, ?, ?, ?, 'MARKETPLACE_SALE', ?, ?)`,
        [transferId, listing.asset_type, listing.asset_id, listing.seller_user_id, buyerUserId, listing.fee_amount, txHash]
      );

      // 4. Record to blockchain_transactions
      await connection.query(
        `INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, chain_id, status, gas_used, confirmed_at)
         VALUES (UUID(), ?, 'RESALE_OPERATOR_ESCROW', 'RTT', ?, 31337, 'CONFIRMED', 142000, NOW())`,
        [txHash, listing.asset_id]
      );

      await connection.commit();
      return { success: true, listingId, newOwner: buyerWalletAddress, transferId, txHash };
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

      if (listing.seller_user_id !== sellerUserId) {
        throw new Error("Unauthorized: You do not own this listing");
      }
      if (listing.status !== "ACTIVE") {
        throw new Error(`Cannot cancel listing with status: ${listing.status}`);
      }

      // Mark listing CANCELLED
      await connection.query("UPDATE listings SET status = 'CANCELLED' WHERE id = ?", [listingId]);

      // Revert RTT to MINTED
      await connection.query("UPDATE rtts SET status = 'MINTED' WHERE id = ?", [listing.asset_id]);

      await connection.commit();
      return { success: true, listingId, status: "CANCELLED" };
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
