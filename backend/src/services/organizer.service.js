const pool = require("../config/database");
const { encryptSecret } = require("../security/secretEncryption");
const { v4: uuidv4 } = require("uuid");
const logger = require("../utils/logger");

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function identityForExport(value) {
  const { maskPII } = require("../security/encryption");
  return maskPII(String(value || ""));
}

function publicBankSettings({ bankId, accountNumber, accountHolderName, payosClientId, payosApiKey, payosChecksumKey, payosConfigured }) {
  return {
    success: true,
    bankId,
    accountNumber,
    accountHolderName,
    payosConfigured: payosConfigured ?? Boolean(payosClientId && payosApiKey && payosChecksumKey),
  };
}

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
        bankId: "",
        accountNumber: "",
        accountHolderName: "",
        payosClientId: "",
        payosApiKey: "",
        payosChecksumKey: "",
      };
    }
    return {
      bankId: rows[0].bank_id,
      accountNumber: rows[0].account_number,
      accountHolderName: rows[0].account_holder_name,
      payosConfigured: Boolean(rows[0].payos_client_id && rows[0].payos_api_key && rows[0].payos_checksum_key),
      payosClientId: "",
      payosApiKey: "",
      payosChecksumKey: "",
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
         payos_client_id = COALESCE(VALUES(payos_client_id), payos_client_id),
         payos_api_key = COALESCE(VALUES(payos_api_key), payos_api_key),
         payos_checksum_key = COALESCE(VALUES(payos_checksum_key), payos_checksum_key)`,
      [organizerUserId, bankId || "MB", accountNumber, accountHolderName,
       payosClientId ? encryptSecret(payosClientId, "payment") : null,
       payosApiKey ? encryptSecret(payosApiKey, "payment") : null,
       payosChecksumKey ? encryptSecret(payosChecksumKey, "payment") : null]
    );

    const [configuration] = await pool.query(
      `SELECT (payos_client_id IS NOT NULL AND payos_api_key IS NOT NULL AND payos_checksum_key IS NOT NULL) AS payos_configured
       FROM organizer_settings WHERE user_id = ? LIMIT 1`,
      [organizerUserId]
    );
    const payosConfigured = Boolean(configuration[0]?.payos_configured);
    logger.info("organizer_payment_settings_updated", { organizerUserId, bankId, payosConfigured });

    return publicBankSettings({ bankId, accountNumber, accountHolderName, payosConfigured });
  }

  /**
   * Get High-Level Analytics for Organizer & Admin Dashboard
   */
  async getDashboardAnalytics(userId, userRole) {
    const isAdmin = userRole === "ADMIN";

    // Build organizer filter clause
    const eventFilter = isAdmin ? "" : "AND e.organizer_id = ?";
    const eventParams = isAdmin ? [] : [userId];

    // 1. Revenue Metrics (scoped to organizer's events)
    const [primaryRevenue] = await pool.query(
      `SELECT COALESCE(SUM(p.amount), 0) as total
       FROM payments p
       JOIN orders o ON p.order_id = o.id
       JOIN events e ON o.event_id = e.id
       WHERE p.status = 'SUCCESS' ${eventFilter}`,
      eventParams
    );

    const [secondaryStats] = await pool.query(
      `SELECT COALESCE(SUM(l.listing_price), 0) as total_volume,
              COALESCE(SUM(l.fee_amount), 0) as total_fees,
              COUNT(*) as total_sales
       FROM listings l
       JOIN rtts r ON l.asset_id = r.id
       JOIN events e ON r.event_id = e.id
       WHERE l.status = 'SOLD' ${eventFilter}`,
      eventParams
    );

    // 2. Ticket Lifecycle Funnel (scoped)
    const [rtbCount] = await pool.query(
      `SELECT COUNT(*) as count FROM rtbs rb JOIN orders o ON rb.order_id = o.id JOIN events e ON o.event_id = e.id WHERE 1=1 ${eventFilter}`,
      eventParams
    );
    const [rttCount] = await pool.query(
      `SELECT COUNT(*) as count FROM rtts r JOIN events e ON r.event_id = e.id WHERE 1=1 ${eventFilter}`,
      eventParams
    );
    const [finalTicketCount] = await pool.query(
      `SELECT COUNT(*) as count FROM tickets t JOIN events e ON t.event_id = e.id WHERE 1=1 ${eventFilter}`,
      eventParams
    );
    const [usedTicketCount] = await pool.query(
      `SELECT COUNT(*) as count FROM tickets t JOIN events e ON t.event_id = e.id WHERE t.status = 'USED' ${eventFilter}`,
      eventParams
    );

    // 3. Event Breakdown (scoped)
    const [eventBreakdown] = await pool.query(
      `SELECT e.id, e.name, e.banner_url, e.start_at, e.sales_status,
              v.name as venue_name, v.total_capacity,
              COALESCE(COUNT(DISTINCT t.id), 0) as tickets_issued,
              COALESCE(COUNT(DISTINCT CASE WHEN t.status = 'USED' THEN t.id END), 0) as tickets_checked_in
       FROM events e
       LEFT JOIN venues v ON e.venue_id = v.id
       LEFT JOIN tickets t ON e.id = t.event_id
       WHERE 1=1 ${eventFilter}
       GROUP BY e.id, e.name, e.banner_url, e.start_at, e.sales_status, v.name, v.total_capacity
       ORDER BY e.start_at ASC`,
      eventParams
    );

    // 4. Real-time Blockchain Transactions Audit Trail (scoped via entity references)
    const [recentBlockchainTxs] = isAdmin
      ? await pool.query(`SELECT bt.* FROM blockchain_transactions bt ORDER BY bt.created_at DESC LIMIT 15`)
      : [[]];

    // 5. Recent Outbox Sync Status
    const [outboxStats] = isAdmin ? await pool.query(
      `SELECT status, COUNT(*) as count
       FROM outbox_events
       GROUP BY status`
    ) : [[]];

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

  /**
   * Update Event Sales Status (e.g. GENERAL_SALE, PRESALE, PAUSED, SOLD_OUT)
   */
  async updateEventSalesStatus(organizerUserId, eventId, salesStatus) {
    const validStatuses = ["PRESALE", "GENERAL_SALE", "PAUSED", "SOLD_OUT", "ENDED"];
    if (!validStatuses.includes(salesStatus)) {
      throw new Error(`Invalid status. Must be one of: ${validStatuses.join(", ")}`);
    }

    const [events] = await pool.query(
      "SELECT * FROM events WHERE id = ? AND organizer_id = ?",
      [eventId, organizerUserId]
    );
    if (events.length === 0) {
      throw new Error("Event not found or unauthorized");
    }

    await pool.query("UPDATE events SET sales_status = ?, updated_at = NOW() WHERE id = ?", [salesStatus, eventId]);
    return { eventId, salesStatus, message: `Event status updated to ${salesStatus}` };
  }

  /**
   * Get Attendees for Event and format as CSV
   */
  async getEventAttendeesCSV(organizerUserId, eventId) {
    const { decryptPII } = require("../security/encryption");
    const [events] = await pool.query("SELECT name, organizer_id FROM events WHERE id = ?", [eventId]);
    if (events.length === 0) throw new Error("Event not found");

    // Verify organizer ownership
    if (events[0].organizer_id !== organizerUserId) {
      throw new Error("Unauthorized: you do not own this event");
    }

    const [tickets] = await pool.query(
      `SELECT t.id as ticket_id, t.ticket_code, t.attendee_name, t.attendee_id_card, t.status,
              t.issued_at, t.used_at, u.email as buyer_email, tc.name as category_name
       FROM tickets t
       JOIN users u ON t.owner_user_id = u.id
       LEFT JOIN rtts r ON t.rtt_id = r.id
       LEFT JOIN ticket_categories tc ON r.category_id = tc.id
       WHERE t.event_id = ?
       ORDER BY t.issued_at DESC`,
      [eventId]
    );

    // Build CSV content
    const headers = ["Mã Vé", "Họ và Tên", "Số CCCD", "Hạng Vé", "Email Đặt Mua", "Trạng Thái", "Ngày Phát Hành", "Thời Gian Check-in"];
    const rows = tickets.map((t) => {
      const decryptedCard = decryptPII(t.attendee_id_card);
      const issuedDate = t.issued_at ? new Date(t.issued_at).toLocaleString("vi-VN") : "";
      const usedDate = t.used_at ? new Date(t.used_at).toLocaleString("vi-VN") : "Chưa vào cổng";
      return [
        csvCell(t.ticket_code),
        csvCell(t.attendee_name || ""),
        csvCell(identityForExport(decryptedCard)),
        csvCell(t.category_name || "VIP"),
        csvCell(t.buyer_email || ""),
        csvCell(t.status),
        csvCell(issuedDate),
        csvCell(usedDate),
      ].join(",");
    });

    const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\r\n"); // UTF-8 BOM for Excel support
    return {
      eventName: events[0].name,
      filename: `attendees_${eventId}_${Date.now()}.csv`,
      csvContent,
      count: tickets.length,
    };
  }
}

module.exports = new OrganizerService();
module.exports.csvCell = csvCell;
module.exports.identityForExport = identityForExport;
module.exports.publicBankSettings = publicBankSettings;
