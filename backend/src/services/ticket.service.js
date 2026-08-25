const { v4: uuidv4 } = require("uuid");
const crypto = require("crypto");
const pool = require("../config/database");
const { generateDynamicQRPayload } = require("../qr/qr.generator");
const { encryptPII, decryptPII, maskPII } = require("../security/encryption");
const emailService = require("./email.service");
const launchPolicy = require("../release/launchPolicy");

class TicketService {
  /**
   * Primary Purchase: Buy RTB
   */
  async purchaseRTB(userId, { eventId, categoryId, quantity = 1, paymentMethod = "PAYOS", seatId, lockToken, accessPass }) {
    const { validateRuntimeConfig } = require("../config/runtime");
    const { assertPurchasePaymentMethod } = require("./paymentProviderPolicy");
    const runtime = validateRuntimeConfig(process.env);
    assertPurchasePaymentMethod(runtime, paymentMethod);
    launchPolicy.assertEvent(eventId, "purchase");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // 1. Get Category & check inventory
      const [categories] = await connection.query(
        "SELECT * FROM ticket_categories WHERE id = ? AND event_id = ? FOR UPDATE",
        [categoryId, eventId]
      );
      if (categories.length === 0) throw new Error("Ticket category not found");
      const category = categories[0];
      if (quantity > Number(category.max_per_order || 4)) {
        throw new Error(`Số lượng vượt giới hạn ${category.max_per_order || 4} vé cho mỗi đơn hàng.`);
      }

      const [saleWindows] = await connection.query(
        `SELECT sp.id, e.sales_status FROM sales_phases sp JOIN events e ON e.id = sp.event_id
         WHERE sp.event_id = ? AND sp.status = 'ACTIVE' AND NOW() BETWEEN sp.starts_at AND sp.ends_at
         AND e.sales_status IN ('PRESALE','GENERAL_SALE') AND e.event_status IN ('SCHEDULED','LIVE') LIMIT 1`,
        [eventId]
      );
      if (!saleWindows.length) throw new Error("Ticket sales are not active for this event");
      if (saleWindows[0].sales_status === "GENERAL_SALE") {
        const waitingRoomService = require("./waitingRoom.service");
        await waitingRoomService.assertAccessPass(eventId, userId, accessPass);
      }

      if (seatId) {
        const redis = require("../config/redis");
        const currentLock = await redis.get(`seat:${eventId}:${seatId}`);
        if (!lockToken || currentLock !== lockToken) throw new Error("Seat lock is missing, expired or owned by another checkout");
        const [seats] = await connection.query(
          `SELECT s.id FROM seats s JOIN sections sec ON sec.id = s.section_id
           JOIN events e ON e.venue_id = sec.venue_id WHERE s.id = ? AND e.id = ? FOR UPDATE`,
          [seatId, eventId]
        );
        if (!seats.length) throw new Error("Seat does not belong to this event");
        const [reserved] = await connection.query(
          `SELECT oi.id FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE oi.seat_id = ? AND o.status IN ('PENDING_PAYMENT','PAID','FULFILLING','FULFILLED','REFUND_PENDING')
           LIMIT 1 FOR UPDATE`,
          [seatId]
        );
        if (reserved.length) throw new Error("Seat is already reserved or sold");
      }

      if (category.available_inventory < quantity) {
        throw new Error("Not enough inventory available");
      }

      // Check user & household purchase quota (Max 4 tickets per event)
      const [existingUserPurchases] = await connection.query(
        `SELECT COALESCE(SUM(oi.quantity), 0) as count FROM orders o
         JOIN order_items oi ON o.id = oi.order_id
         WHERE o.event_id = ? AND o.status IN ('PENDING_PAYMENT','PAID','FULFILLING','FULFILLED','REFUND_PENDING') AND o.user_id IN (
           SELECT member_id FROM (
             SELECT ? AS member_id
             UNION SELECT h.head_user_id FROM households h
               LEFT JOIN household_members hm ON hm.household_id = h.id
               WHERE h.head_user_id = ? OR hm.user_id = ?
             UNION SELECT hm2.user_id FROM household_members hm2 JOIN households h2 ON h2.id = hm2.household_id
               LEFT JOIN household_members selfhm ON selfhm.household_id = h2.id
               WHERE h2.head_user_id = ? OR selfhm.user_id = ?
           ) household_users
         )`,
        [eventId, userId, userId, userId, userId, userId]
      );
      const userTotal = (existingUserPurchases[0]?.count || 0) + quantity;
      if (userTotal > (category.max_per_user || 4)) {
        throw new Error(`Bạn đã đạt giới hạn mua tối đa (${category.max_per_user || 4} vé/người dùng) cho sự kiện này.`);
      }

      // 2. Get User Wallet
      const [wallets] = await connection.query("SELECT address FROM wallets WHERE user_id = ?", [userId]);
      if (wallets.length === 0) throw new Error("User wallet not found");
      const userWalletAddress = wallets[0].address;

      // 3. Create Order
      const orderId = "ord-" + uuidv4().slice(0, 8);
      const orderCode = `VTK-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const totalAmount = category.base_price * quantity;
      const initialStatus = "PENDING_PAYMENT";
      const seatLockHash = seatId
        ? crypto.createHash("sha256").update(lockToken).digest("hex")
        : null;

      await connection.query(
        `INSERT INTO orders
         (id, order_code, user_id, event_id, total_amount, final_amount, status, expires_at, seat_lock_token_hash, lock_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE), ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))`,
        [orderId, orderCode, userId, eventId, totalAmount, totalAmount, initialStatus, seatLockHash]
      );

      // 4. Create Order Item & Payment record
      const orderItemId = "oit-" + uuidv4().slice(0, 8);
      await connection.query(
        `INSERT INTO order_items (id, order_id, category_id, seat_id, unit_price, quantity, subtotal)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [orderItemId, orderId, categoryId, seatId || null, category.base_price, quantity, totalAmount]
      );

      if (seatId) {
        const [seatClaim] = await connection.query(
          "UPDATE seats SET status = 'LOCKED' WHERE id = ? AND status = 'AVAILABLE'",
          [seatId]
        );
        if (Number(seatClaim.affectedRows) !== 1) throw new Error("Seat is no longer available");
      }

      // 5. Deduct inventory
      await connection.query(
        "UPDATE ticket_categories SET available_inventory = available_inventory - ? WHERE id = ?",
        [quantity, categoryId]
      );

      // 6. Create RTB records & Outbox event
      const createdRTBs = [];
      for (let i = 0; i < quantity; i++) {
        const rtbId = "rtb-" + uuidv4().slice(0, 8);
        const expiresAt = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 19).replace('T', ' ');

        await connection.query(
          `INSERT INTO rtbs (id, order_id, event_id, category_id, owner_wallet, original_price, status, issued_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', NOW(), ?)`,
          [rtbId, orderId, eventId, categoryId, userWalletAddress, category.base_price, expiresAt]
        );

        createdRTBs.push(rtbId);

      }

      await connection.commit();
      if (seatId) await require("../config/redis").set(`seat:${eventId}:${seatId}`, `ORDER:${orderId}`, "EX", 900);

      return {
        orderId,
        orderCode,
        totalAmount,
        rtbIds: createdRTBs,
        status: initialStatus,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Convert RTB to RTT
   */
  async convertRTBToRTT(userId, rtbId) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // Verify user wallet
      const [wallets] = await connection.query("SELECT address FROM wallets WHERE user_id = ?", [userId]);
      if (wallets.length === 0) throw new Error("User wallet not found");
      const userWalletAddress = wallets[0].address;

      const [rtbs] = await connection.query("SELECT * FROM rtbs WHERE id = ? FOR UPDATE", [rtbId]);
      if (rtbs.length === 0) throw new Error("RTB not found");
      const rtb = rtbs[0];
      if (rtb.quarantined_at) throw new Error("RTB is quarantined by a pending refund");

      // Check ownership
      if (rtb.owner_wallet.toLowerCase() !== userWalletAddress.toLowerCase()) {
        throw new Error("Unauthorized: You do not own this RTB");
      }

      if (rtb.status !== "MINTED" || !rtb.token_id) {
        throw new Error(`Cannot convert RTB with status: ${rtb.status}`);
      }

      // Ownership remains unchanged until the on-chain conversion is confirmed.
      await connection.query("UPDATE rtbs SET status = 'CONVERSION_PENDING' WHERE id = ?", [rtbId]);

      // Mint RTT in DB (preserve token_id from RTB if available)
      const rttId = "rtt-" + uuidv4().slice(0, 8);
      await connection.query(
        `INSERT INTO rtts (id, rtb_id, event_id, category_id, token_id, owner_wallet, status, converted_at)
         VALUES (?, ?, ?, ?, ?, ?, 'PENDING_CHAIN', NOW())`,
        [rttId, rtbId, rtb.event_id, rtb.category_id, rtb.token_id || null, rtb.owner_wallet]
      );

      // Outbox Event & BullMQ Job
      await connection.query(
        `INSERT INTO outbox_events (id, event_key, aggregate_type, aggregate_id, event_type, payload, status)
         VALUES (UUID(), ?, 'RTT', ?, 'CONVERT_RTB_TO_RTT', ?, 'PENDING')`,
        [`CONVERT_RTB_TO_RTT:${rttId}`, rttId, JSON.stringify({ rtbId, rttId, rtbTokenId: rtb.token_id })]
      );

      // Outbox poller will dispatch this to BullMQ

      await connection.commit();
      return { rttId, rtbId, status: "PENDING_CHAIN" };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Assign Attendee and Generate Final Ticket
   */
  async assignAttendee(userId, rttId, { attendeeName, attendeeIdCard }) {
    if (!attendeeName || !attendeeName.trim()) {
      throw new Error("Attendee name is required");
    }
    if (!attendeeIdCard || !attendeeIdCard.trim()) {
      throw new Error("Attendee ID / Citizen ID card is required");
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // Verify user wallet
      const [wallets] = await connection.query("SELECT address FROM wallets WHERE user_id = ?", [userId]);
      if (wallets.length === 0) throw new Error("User wallet not found");
      const userWalletAddress = wallets[0].address;

      const [rtts] = await connection.query("SELECT * FROM rtts WHERE id = ? FOR UPDATE", [rttId]);
      if (rtts.length === 0) throw new Error("RTT not found");
      const rtt = rtts[0];
      if (rtt.quarantined_at) throw new Error("RTT is quarantined by a pending refund");

      // Check ownership
      if (rtt.owner_wallet.toLowerCase() !== userWalletAddress.toLowerCase()) {
        throw new Error("Unauthorized: You do not own this RTT");
      }

      if (rtt.status !== "MINTED") {
        throw new Error(`RTT is not in MINTED state (Status: ${rtt.status})`);
      }

      const ticketId = "tck-" + uuidv4().slice(0, 8);
      const ticketCode = "TKT-" + Math.floor(100000 + Math.random() * 900000);
      const encryptedCard = encryptPII(attendeeIdCard.trim());
      const ticketHash = "0x" + crypto.createHash("sha256").update(ticketId + attendeeIdCard.trim() + Date.now()).digest("hex");

      // Update RTT status
      await connection.query("UPDATE rtts SET status = 'CONVERTED_TO_TICKET' WHERE id = ?", [rttId]);

      // Create Final Ticket with encrypted PII
      await connection.query(
        `INSERT INTO tickets (id, ticket_code, rtt_id, event_id, owner_user_id, attendee_name, attendee_id_card, ticket_hash, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
        [ticketId, ticketCode, rttId, rtt.event_id, userId, attendeeName.trim(), encryptedCard, ticketHash]
      );

      // Persist in the same transaction; only the outbox process may enqueue BullMQ jobs.
      await connection.query(
        `INSERT INTO outbox_events (id, event_key, aggregate_type, aggregate_id, event_type, payload, status)
         VALUES (UUID(), ?, 'TICKET', ?, 'REGISTER_TICKET', ?, 'PENDING')`,
        [`REGISTER_TICKET:${ticketId}`, ticketId, JSON.stringify({
          ticketId, ticketHash, eventId: rtt.event_id, rttTokenId: rtt.token_id || 0,
        })]
      );

      // Get event info for email
      const [events] = await connection.query(
        `SELECT e.name as event_name, e.start_at, v.name as venue_name, u.email as user_email
         FROM events e
         LEFT JOIN venues v ON e.venue_id = v.id
         JOIN users u ON u.id = ?
         WHERE e.id = ?`,
        [userId, rtt.event_id]
      );

      await connection.commit();

      if (events.length > 0) {
        emailService.sendTicketIssuedEmail(events[0].user_email, {
          ticketCode,
          eventName: events[0].event_name,
          attendeeName: attendeeName.trim(),
          venueName: events[0].venue_name,
          startAt: events[0].start_at,
          seatLabel: "Khán đài A (VIP)",
        }).catch((e) => console.error("[TicketService] Email error:", e.message));
      }

      return { ticketId, ticketCode, ticketHash, status: "ACTIVE" };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Get all user tickets (RTB, RTT, Final Tickets)
   */
  async getMyTickets(userId) {
    const [wallets] = await pool.query("SELECT address FROM wallets WHERE user_id = ?", [userId]);
    const walletAddress = wallets.length > 0 ? wallets[0].address : "";

    const [rtbs] = await pool.query(
      `SELECT r.*, e.name as event_name, e.banner_url, c.name as category_name
       FROM rtbs r
       JOIN events e ON r.event_id = e.id
       JOIN ticket_categories c ON r.category_id = c.id
       WHERE r.owner_wallet = ? AND r.status != 'BURNED'
       ORDER BY r.issued_at DESC`,
      [walletAddress]
    );

    const [rtts] = await pool.query(
      `SELECT rt.*, e.name as event_name, e.banner_url, c.name as category_name
       FROM rtts rt
       JOIN events e ON rt.event_id = e.id
       JOIN ticket_categories c ON rt.category_id = c.id
       WHERE rt.owner_wallet = ? AND rt.status = 'MINTED'
       ORDER BY rt.converted_at DESC`,
      [walletAddress]
    );

    const [tickets] = await pool.query(
      `SELECT t.*, e.name as event_name, e.banner_url, e.start_at, e.end_at, v.name as venue_name, v.location
       FROM tickets t
       JOIN events e ON t.event_id = e.id
       LEFT JOIN venues v ON e.venue_id = v.id
       WHERE t.owner_user_id = ? OR t.attendee_user_id = ?
       ORDER BY t.issued_at DESC`,
      [userId, userId]
    );

    // Decrypt and mask PII for user view
    const formattedTickets = tickets.map((t) => {
      const decryptedCard = decryptPII(t.attendee_id_card);
      return {
        ...t,
        attendee_id_card_masked: maskPII(decryptedCard),
      };
    });

    return { rtbs, rtts, tickets: formattedTickets };
  }

  /**
   * P2P Transfer RTT to another user/wallet
   */
  async transferRTT(fromUserId, rttId, { recipientEmail, recipientAddress }) {
    if (!recipientEmail && !recipientAddress) {
      throw new Error("Recipient email or wallet address is required");
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // Get sender wallet
      const [fromWallets] = await connection.query("SELECT address FROM wallets WHERE user_id = ?", [fromUserId]);
      if (fromWallets.length === 0) throw new Error("Sender wallet not found");
      const fromWalletAddress = fromWallets[0].address;

      // Find recipient
      let recipientUserId = null;
      let recipientWalletAddress = recipientAddress;

      if (recipientEmail) {
        const [users] = await connection.query(
          "SELECT u.id, w.address as wallet_address FROM users u LEFT JOIN wallets w ON u.id = w.user_id WHERE u.email = ?",
          [recipientEmail.trim().toLowerCase()]
        );
        if (users.length === 0) throw new Error("Recipient with this email not found");
        recipientUserId = users[0].id;
        recipientWalletAddress = users[0].wallet_address;
      } else if (recipientAddress) {
        const [wallets] = await connection.query("SELECT user_id, address FROM wallets WHERE address = ?", [recipientAddress.trim()]);
        if (wallets.length > 0) {
          recipientUserId = wallets[0].user_id;
          recipientWalletAddress = wallets[0].address;
        }
      }

      if (!recipientWalletAddress) {
        throw new Error("Recipient does not have an active custodial or external wallet");
      }

      if (recipientWalletAddress.toLowerCase() === fromWalletAddress.toLowerCase()) {
        throw new Error("Cannot transfer ticket to yourself");
      }

      // Check RTT asset
      const [rtts] = await connection.query("SELECT * FROM rtts WHERE id = ? FOR UPDATE", [rttId]);
      if (rtts.length === 0) throw new Error("RTT not found");
      const rtt = rtts[0];
      if (rtt.quarantined_at) throw new Error("RTT is quarantined by a pending refund");

      if (rtt.owner_wallet.toLowerCase() !== fromWalletAddress.toLowerCase()) {
        throw new Error("Unauthorized: You do not own this RTT");
      }
      if (rtt.status !== "MINTED") {
        throw new Error(`Cannot transfer RTT with status: ${rtt.status}`);
      }

      // Check transfer policy
      const [policies] = await connection.query("SELECT * FROM event_resale_policies WHERE event_id = ?", [rtt.event_id]);
      if (policies.length > 0 && policies[0].transfer_enabled === 0) {
        throw new Error("P2P ticket transfer is disabled for this event");
      }

      // Stage ownership; worker finalizes only after the on-chain receipt is confirmed.
      await connection.query("UPDATE rtts SET pending_owner_wallet = ?, status = 'TRANSFER_PENDING' WHERE id = ?", [recipientWalletAddress, rttId]);

      // Record transfer log
      const transferId = "trf-" + uuidv4().slice(0, 8);
      const txHash = null;
      await connection.query(
        `INSERT INTO transfers (id, asset_type, asset_id, from_user_id, to_user_id, transfer_type, fee_amount, tx_hash)
         VALUES (?, 'RTT', ?, ?, ?, 'P2P_GIFT', 0, ?)`,
        [transferId, rttId, fromUserId, recipientUserId, txHash]
      );

      // Outbox event & BullMQ Job
      await connection.query(
        `INSERT INTO outbox_events (id, event_key, aggregate_type, aggregate_id, event_type, payload, status)
         VALUES (UUID(), ?, 'RTT', ?, 'TRANSFER_RTT', ?, 'PENDING')`,
        [`TRANSFER_RTT:${transferId}`, rttId, JSON.stringify({ rttId, fromAddress: fromWalletAddress, toAddress: recipientWalletAddress, tokenId: rtt.token_id })]
      );

      // Outbox poller will dispatch this to BullMQ

      await connection.commit();
      return { success: true, transferId, rttId, pendingOwner: recipientWalletAddress, status: "PENDING_CHAIN" };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Generate Dynamic QR Code for a ticket
   */
  async getTicketDynamicQR(userId, ticketId) {
    const [tickets] = await pool.query(
      "SELECT * FROM tickets WHERE id = ? AND (owner_user_id = ? OR attendee_user_id = ?)",
      [ticketId, userId, userId]
    );
    if (tickets.length === 0) throw new Error("Ticket not found or unauthorized");
    const ticket = tickets[0];

    if (ticket.quarantined_at) {
      throw new Error("Ticket is quarantined by a pending refund");
    }

    if (ticket.status !== "ACTIVE") {
      throw new Error(`Ticket is not active (status: ${ticket.status})`);
    }

    return await generateDynamicQRPayload(ticket.id, ticket.ticket_code, ticket.event_id);
  }
}

module.exports = new TicketService();
