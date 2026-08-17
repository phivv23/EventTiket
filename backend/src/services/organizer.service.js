const pool = require("../config/database");
const { v4: uuidv4 } = require("uuid");
const logger = require("../utils/logger");

class OrganizerService {
  /**
   * Create Real Event with Categories and Seating Layout
   */
  async createEvent(organizerUserId, data) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const {
        name,
        description = "",
        venueName = "Sân Vận Động Quốc Gia Mỹ Đình, Hà Nội",
        totalCapacity = 5000,
        bannerUrl = "https://images.unsplash.com/photo-1540039155733-5bb30b53aa14?auto=format&fit=crop&w=1200&q=80",
        startAt,
        endAt,
        presaleStartAt,
        presaleEndAt,
        maxPerUser = 4,
        categories = [],
      } = data;

      // 1. Create Venue if not exist
      const venueId = "ven-" + uuidv4().slice(0, 8);
      await connection.query(
        `INSERT INTO venues (id, name, location, total_capacity)
         VALUES (?, ?, ?, ?)`,
        [venueId, venueName, venueName, totalCapacity]
      );

      // 2. Create Event
      const eventId = "evt-" + uuidv4().slice(0, 8);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") + "-" + Date.now().toString().slice(-4);
      const eventStart = startAt ? new Date(startAt).toISOString().slice(0, 19).replace("T", " ") : new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 19).replace("T", " ");
      const eventEnd = endAt ? new Date(endAt).toISOString().slice(0, 19).replace("T", " ") : new Date(Date.now() + 30 * 86400000 + 4 * 3600000).toISOString().slice(0, 19).replace("T", " ");

      await connection.query(
        `INSERT INTO events (id, organizer_id, venue_id, name, slug, description, banner_url, start_at, end_at, sales_status, event_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'GENERAL_SALE', 'SCHEDULED')`,
        [eventId, organizerUserId, venueId, name, slug, description, bannerUrl, eventStart, eventEnd]
      );

      // Create Event Resale Policy with Price Cap 110%
      await connection.query(
        `INSERT INTO event_resale_policies (id, event_id, resale_enabled, max_price_multiplier, platform_fee_percent, organizer_royalty_percent, max_resale_count, cooldown_hours, transfer_enabled)
         VALUES (UUID(), ?, 1, 1.10, 5.00, 2.50, 2, 24, 1)`,
        [eventId]
      );

      // 3. Create Ticket Categories, Sections and Seats
      const defaultCategories = categories.length > 0 ? categories : [
        { name: "Khán đài A (VIP)", basePrice: 1500000, totalQuantity: 100, maxPerUser: 4, hasSeatAssignment: true },
        { name: "Khán đài B (Phổ thông)", basePrice: 800000, totalQuantity: 300, maxPerUser: 4, hasSeatAssignment: true },
      ];

      for (const cat of defaultCategories) {
        const catId = "cat-" + uuidv4().slice(0, 8);
        const qty = Number(cat.totalQuantity || 100);
        const price = Number(cat.basePrice || 500000);

        await connection.query(
          `INSERT INTO ticket_categories (id, event_id, name, base_price, total_inventory, available_inventory, max_per_order, max_per_user)
           VALUES (?, ?, ?, ?, ?, ?, 4, ?)`,
          [catId, eventId, cat.name, price, qty, qty, cat.maxPerUser || maxPerUser]
        );

        // Create Section in Venue
        const sectionId = "sec-" + uuidv4().slice(0, 8);
        await connection.query(
          `INSERT INTO sections (id, venue_id, name, capacity)
           VALUES (?, ?, ?, ?)`,
          [sectionId, venueId, cat.name, qty]
        );

        // Generate Seat layout for reserved seating
        if (cat.hasSeatAssignment !== false) {
          const seatRows = ["A", "B", "C", "D", "E"];
          const seatsPerRow = Math.min(20, Math.ceil(qty / seatRows.length));
          let seatCount = 0;

          for (const row of seatRows) {
            for (let num = 1; num <= seatsPerRow; num++) {
              if (seatCount >= qty) break;
              const seatId = "st-" + uuidv4().slice(0, 8);
              await connection.query(
                `INSERT INTO seats (id, section_id, row_label, seat_number, status)
                 VALUES (?, ?, ?, ?, 'AVAILABLE')`,
                [seatId, sectionId, row, String(num)]
              );
              seatCount++;
            }
          }
        }
      }

      await connection.commit();
      logger.info(`[OrganizerService] Event "${name}" created successfully (ID: ${eventId}) by organizer ${organizerUserId}`);

      return {
        success: true,
        eventId,
        name,
        venueName,
        totalCapacity,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Get Organizer Bank Account Settings
   */
  async getBankSettings(organizerUserId) {
    const [rows] = await pool.query(
      "SELECT * FROM organizer_settings WHERE user_id = ?",
      [organizerUserId]
    );
    if (rows.length === 0) {
      return {
        bankId: "MB",
        accountNumber: "0934567890",
        accountHolderName: "BAN TO CHUC VIETTICKET",
        payosClientId: "",
        payosApiKey: "",
        payosChecksumKey: "",
      };
    }
    return {
      bankId: rows[0].bank_id,
      accountNumber: rows[0].account_number,
      accountHolderName: rows[0].account_holder_name,
      payosClientId: rows[0].payos_client_id || "",
      payosApiKey: rows[0].payos_api_key || "",
      payosChecksumKey: rows[0].payos_checksum_key || "",
    };
  }

  /**
   * Update Organizer Bank Account Settings & PayOS credentials
   */
  async updateBankSettings(organizerUserId, { bankId, accountNumber, accountHolderName, payosClientId, payosApiKey, payosChecksumKey }) {
    await pool.query(
      `INSERT INTO organizer_settings (id, user_id, bank_id, account_number, account_holder_name, payos_client_id, payos_api_key, payos_checksum_key)
       VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         bank_id = VALUES(bank_id),
         account_number = VALUES(account_number),
         account_holder_name = VALUES(account_holder_name),
         payos_client_id = VALUES(payos_client_id),
         payos_api_key = VALUES(payos_api_key),
         payos_checksum_key = VALUES(payos_checksum_key)`,
      [organizerUserId, bankId || "MB", accountNumber, accountHolderName, payosClientId || null, payosApiKey || null, payosChecksumKey || null]
    );

    logger.info(`[OrganizerService] Updated bank/PayOS settings for organizer ${organizerUserId}: ${bankId} - ${accountNumber}`);

    return {
      success: true,
      bankId,
      accountNumber,
      accountHolderName,
      payosClientId,
      payosApiKey,
      payosChecksumKey,
    };
  }

  /**
   * Get High-Level Analytics for Organizer & Admin Dashboard
   */
  async getDashboardAnalytics(userId, userRole) {
    // 1. Revenue Metrics
    const [primaryRevenue] = await pool.query(
      "SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE status = 'SUCCESS'"
    );

    const [secondaryStats] = await pool.query(
      `SELECT COALESCE(SUM(listing_price), 0) as total_volume,
              COALESCE(SUM(fee_amount), 0) as total_fees,
              COUNT(*) as total_sales
       FROM listings WHERE status = 'SOLD'`
    );

    // 2. Ticket Lifecycle Funnel
    const [rtbCount] = await pool.query("SELECT COUNT(*) as count FROM rtbs");
    const [rttCount] = await pool.query("SELECT COUNT(*) as count FROM rtts");
    const [finalTicketCount] = await pool.query("SELECT COUNT(*) as count FROM tickets");
    const [usedTicketCount] = await pool.query("SELECT COUNT(*) as count FROM tickets WHERE status = 'USED'");

    // 3. Event Breakdown
    const [eventBreakdown] = await pool.query(
      `SELECT e.id, e.name, e.banner_url, e.start_at, e.sales_status,
              v.name as venue_name, v.total_capacity,
              COALESCE(COUNT(DISTINCT t.id), 0) as tickets_issued,
              COALESCE(COUNT(DISTINCT CASE WHEN t.status = 'USED' THEN t.id END), 0) as tickets_checked_in
       FROM events e
       LEFT JOIN venues v ON e.venue_id = v.id
       LEFT JOIN tickets t ON e.id = t.event_id
       GROUP BY e.id, e.name, e.banner_url, e.start_at, e.sales_status, v.name, v.total_capacity
       ORDER BY e.start_at ASC`
    );

    // 4. Real-time Blockchain Transactions Audit Trail
    const [recentBlockchainTxs] = await pool.query(
      `SELECT bt.*
       FROM blockchain_transactions bt
       ORDER BY bt.created_at DESC
       LIMIT 15`
    );

    // 5. Recent Outbox Sync Status
    const [outboxStats] = await pool.query(
      `SELECT status, COUNT(*) as count
       FROM outbox_events
       GROUP BY status`
    );

    // Estimate Organizer Royalties (~2.5% of secondary volume)
    const secondaryVolume = Number(secondaryStats[0]?.total_volume || 0);
    const estimatedRoyalties = (secondaryVolume * 2.5) / 100;

    return {
      financials: {
        primaryRevenue: Number(primaryRevenue[0]?.total || 0),
        secondaryVolume,
        platformFees: Number(secondaryStats[0]?.total_fees || 0),
        organizerRoyalties: estimatedRoyalties,
        totalSalesCount: Number(secondaryStats[0]?.total_sales || 0),
      },
      lifecycleFunnel: {
        rtbMinted: rtbCount[0]?.count || 0,
        rttConverted: rttCount[0]?.count || 0,
        ticketsIssued: finalTicketCount[0]?.count || 0,
        ticketsUsed: usedTicketCount[0]?.count || 0,
        checkinRate: finalTicketCount[0]?.count > 0
          ? ((usedTicketCount[0]?.count / finalTicketCount[0]?.count) * 100).toFixed(1)
          : 0,
      },
      events: eventBreakdown,
      blockchainTxs: recentBlockchainTxs,
      outboxStats,
    };
  }
}

module.exports = new OrganizerService();
