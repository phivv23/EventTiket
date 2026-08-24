const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");
const { verifyDynamicQRPayload, signOfflineCatalog } = require("../qr/qr.generator");
const { blockchainQueue } = require("../queue/blockchain.queue");

class CheckinService {
  async assertGateAccess(userId, eventId, gateId, deviceId = null) {
    const [users] = await pool.query("SELECT role FROM users WHERE id = ? AND status = 'ACTIVE'", [userId]);
    if (!users.length) throw new Error("Staff account is inactive");
    if (users[0].role === "ADMIN") return;
    if (users[0].role === "ORGANIZER") {
      const [events] = await pool.query("SELECT id FROM events WHERE id = ? AND organizer_id = ?", [eventId, userId]);
      if (events.length) return;
    }
    const [assignments] = await pool.query(
      `SELECT id FROM staff_gate_assignments WHERE staff_id = ? AND event_id = ? AND gate_id = ?
       AND active = 1 AND (device_id IS NULL OR device_id = ?) LIMIT 1`,
      [userId, eventId, gateId, deviceId]
    );
    if (!assignments.length) throw new Error("Staff is not assigned to this event gate/device");
  }

  /**
   * Gate Staff Scan & Verify Dynamic QR
   */
  async scanAndVerify(staffUserId, { qrPayload, gateId = "GATE-A" }) {
    let parsedPayload;
    try {
      parsedPayload = typeof qrPayload === "string" ? JSON.parse(qrPayload) : qrPayload;
    } catch (_) {
      throw new Error("Invalid QR data format");
    }

    // 1. Verify cryptographic HMAC signature & Nonce replay
    const verification = await verifyDynamicQRPayload(parsedPayload);
    if (!verification.valid) {
      await pool.query(
        "INSERT INTO audit_logs (id, user_id, action, ip_address, details) VALUES (UUID(), ?, 'CHECKIN_REJECTED', '', ?)",
        [staffUserId, JSON.stringify({ gateId, reason: verification.reason })]
      );
      return {
        success: false,
        result: "REJECTED",
        reason: verification.reason,
      };
    }

    const { ticketId, eventId } = verification;
    await this.assertGateAccess(staffUserId, eventId, gateId);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // 2. Fetch Ticket & lock row
      const [tickets] = await connection.query(
        `SELECT t.*, e.name as event_name, e.start_at, e.end_at
         FROM tickets t
         JOIN events e ON t.event_id = e.id
         WHERE t.id = ? FOR UPDATE`,
        [ticketId]
      );

      if (tickets.length === 0) {
        return { success: false, result: "REJECTED", reason: "Ticket not found in database" };
      }

      const ticket = tickets[0];

      // 3. Status checks
      if (ticket.status === "USED") {
        const reason = "Ticket has already been used (Used at: " + (ticket.used_at ? new Date(ticket.used_at).toLocaleString("vi-VN") : "prior scan") + ")";
        // Log rejected checkin
        await connection.query(
          `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, reason, scanned_at)
           VALUES (UUID(), ?, ?, ?, ?, 0, 'REJECTED', ?, NOW())`,
          [ticketId, ticket.event_id, gateId, staffUserId, reason]
        );
        await connection.commit();
        return { success: false, result: "REJECTED", reason, ticketCode: ticket.ticket_code };
      }
      if (ticket.status !== "ACTIVE") {
        const reason = `Ticket is not active (Status: ${ticket.status})`;
        // Log rejected checkin
        await connection.query(
          `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, reason, scanned_at)
           VALUES (UUID(), ?, ?, ?, ?, 0, 'REJECTED', ?, NOW())`,
          [ticketId, ticket.event_id, gateId, staffUserId, reason]
        );
        await connection.commit();
        return { success: false, result: "REJECTED", reason, ticketCode: ticket.ticket_code };
      }

      // 4. Mark ticket as USED
      await connection.query("UPDATE tickets SET status = 'USED', used_at = NOW() WHERE id = ?", [ticketId]);

      // 5. Record Check-in Log
      const checkinId = "chk-" + uuidv4().slice(0, 8);
      await connection.query(
        `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, scanned_at)
         VALUES (?, ?, ?, ?, ?, 0, 'SUCCESS', NOW())`,
        [checkinId, ticketId, ticket.event_id, gateId, staffUserId]
      );

      // 6. Transactional Outbox event (Outbox poller will dispatch to BullMQ)
      await connection.query(
        `INSERT INTO outbox_events (id, event_key, aggregate_type, aggregate_id, event_type, payload, status)
         VALUES (UUID(), ?, 'TICKET', ?, 'MARK_TICKET_USED', ?, 'PENDING')`,
        [
          `MARK_TICKET_USED:${checkinId}`,
          ticketId,
          JSON.stringify({
            ticketId,
            ticketHash: ticket.ticket_hash,
            gateId,
          }),
        ]
      );

      await connection.commit();

      return {
        success: true,
        result: "SUCCESS",
        ticketCode: ticket.ticket_code,
        attendeeName: ticket.attendee_name,
        eventName: ticket.event_name,
        gateId,
        scannedAt: new Date().toISOString(),
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Get Recent Check-ins for Staff Dashboard
   */
  async getRecentCheckins() {
    const [checkins] = await pool.query(
      `SELECT c.*, t.ticket_code, t.attendee_name, e.name as event_name, u.full_name as staff_name
       FROM checkins c
       LEFT JOIN tickets t ON c.ticket_id = t.id
       LEFT JOIN events e ON c.event_id = e.id
       LEFT JOIN users u ON c.staff_id = u.id
       ORDER BY c.scanned_at DESC
       LIMIT 50`
    );
    return checkins;
  }

  /**
   * Get Check-in summary statistics for Gate / Dashboard
   */
  async getCheckinStats() {
    const [totalScans] = await pool.query("SELECT COUNT(*) as count FROM checkins");
    const [successScans] = await pool.query("SELECT COUNT(*) as count FROM checkins WHERE result = 'SUCCESS'");
    const [rejectedScans] = await pool.query("SELECT COUNT(*) as count FROM checkins WHERE result = 'REJECTED'");
    const [gateStats] = await pool.query(
      `SELECT gate_id, COUNT(*) as total,
              SUM(CASE WHEN result = 'SUCCESS' THEN 1 ELSE 0 END) as success_count,
              SUM(CASE WHEN result = 'REJECTED' THEN 1 ELSE 0 END) as rejected_count
       FROM checkins
       GROUP BY gate_id`
    );

    return {
      totalScans: totalScans[0]?.count || 0,
      successCount: successScans[0]?.count || 0,
      rejectedCount: rejectedScans[0]?.count || 0,
      gateBreakdown: gateStats,
    };
  }

  /**
   * Export Encrypted Offline Catalog for Handheld Devices
   */
  async getEventOfflineCatalog(staffUserId, eventId, gateId, deviceId) {
    await this.assertGateAccess(staffUserId, eventId, gateId, deviceId);
    const [tickets] = await pool.query(
      `SELECT t.id, t.ticket_code, t.ticket_hash, t.attendee_name, t.status, e.name as event_name
       FROM tickets t
       JOIN events e ON t.event_id = e.id
       WHERE t.event_id = ? AND t.status = 'ACTIVE'`,
      [eventId]
    );

    return signOfflineCatalog({
      eventId,
      gateId,
      deviceId,
      revision: cryptoRevision(tickets),
      exportedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      ticketCount: tickets.length,
      tickets: tickets.map((t) => ({
        id: t.id,
        code: t.ticket_code,
        hash: t.ticket_hash,
      })),
    });
  }

  /**
   * Batch Sync Offline Check-ins from Gate Staff
   */
  async syncOfflineCheckins(staffUserId, { scans = [], deviceId, catalogRevision }) {
    if (!Array.isArray(scans) || scans.length === 0) {
      return { totalReceived: 0, processedSuccess: 0, alreadyUsed: 0, rejected: 0 };
    }

    let processedSuccess = 0;
    let alreadyUsed = 0;
    let rejected = 0;

    for (const scan of scans) {
      const { scanId, ticketId, eventId, gateId = "GATE-OFFLINE", scannedAt, qrPayload } = scan;
      if (!scanId || !ticketId || !eventId || !deviceId || !catalogRevision) {
        rejected++;
        continue;
      }

      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();

        const [duplicates] = await connection.query("SELECT result FROM offline_scan_receipts WHERE scan_id = ?", [scanId]);
        if (duplicates.length) {
          await connection.commit();
          if (duplicates[0].result === "SUCCESS") processedSuccess++; else if (duplicates[0].result === "CONFLICT") alreadyUsed++; else rejected++;
          continue;
        }

        await this.assertGateAccess(staffUserId, eventId, gateId, deviceId);
        let parsedOfflinePayload;
        try { parsedOfflinePayload = typeof qrPayload === "string" ? JSON.parse(qrPayload) : qrPayload; } catch { parsedOfflinePayload = null; }
        const verification = await verifyDynamicQRPayload(parsedOfflinePayload, { consumeNonce: false, allowExpired: true });
        if (!verification.valid || verification.ticketId !== ticketId || verification.eventId !== eventId) {
          await connection.query(
            "INSERT INTO offline_scan_receipts (scan_id, device_id, ticket_id, event_id, gate_id, result, scanned_at) VALUES (?, ?, ?, ?, ?, 'REJECTED', ?)",
            [scanId, deviceId, ticketId, eventId, gateId, scannedAt]
          );
          rejected++;
          await connection.commit();
          continue;
        }

        const [tickets] = await connection.query(
          "SELECT * FROM tickets WHERE id = ? FOR UPDATE",
          [ticketId]
        );

        if (tickets.length === 0) {
          rejected++;
          await connection.commit();
          continue;
        }

        const ticket = tickets[0];

        if (ticket.status === "USED") {
          alreadyUsed++;
          await connection.query(
            "INSERT INTO offline_scan_receipts (scan_id, device_id, ticket_id, event_id, gate_id, result, scanned_at) VALUES (?, ?, ?, ?, ?, 'CONFLICT', ?)",
            [scanId, deviceId, ticketId, eventId, gateId, scannedAt]
          );
          // Record conflict scan
          await connection.query(
            `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, reason, scanned_at)
             VALUES (UUID(), ?, ?, ?, ?, 1, 'REJECTED', 'Offline Sync Conflict: Already used in online DB', ?)`,
            [ticketId, ticket.event_id, gateId, staffUserId, scannedAt ? new Date(scannedAt) : new Date()]
          );
        } else {
          // Mark ticket as USED
          await connection.query(
            "UPDATE tickets SET status = 'USED', used_at = ? WHERE id = ?",
            [scannedAt ? new Date(scannedAt) : new Date(), ticketId]
          );

          // Record Check-in Log with offline flag
          const checkinId = "chk-off-" + uuidv4().slice(0, 8);
          await connection.query(
            `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, scanned_at)
             VALUES (?, ?, ?, ?, ?, 1, 'SUCCESS', ?)`,
            [checkinId, ticketId, ticket.event_id, gateId, staffUserId, scannedAt ? new Date(scannedAt) : new Date()]
          );

          // Transactional Outbox event (Outbox poller will dispatch to BullMQ)
          await connection.query(
            `INSERT INTO outbox_events (id, event_key, aggregate_type, aggregate_id, event_type, payload, status)
             VALUES (UUID(), ?, 'TICKET', ?, 'MARK_TICKET_USED', ?, 'PENDING')`,
            [
              `MARK_TICKET_USED:${scanId}`,
              ticketId,
              JSON.stringify({
                ticketId,
                ticketHash: ticket.ticket_hash,
                gateId,
              }),
            ]
          );

          processedSuccess++;
          await connection.query(
            "INSERT INTO offline_scan_receipts (scan_id, device_id, ticket_id, event_id, gate_id, result, scanned_at) VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?)",
            [scanId, deviceId, ticketId, eventId, gateId, scannedAt]
          );
        }

        await connection.commit();
      } catch (err) {
        await connection.rollback();
        rejected++;
      } finally {
        connection.release();
      }
    }

    return {
      totalReceived: scans.length,
      processedSuccess,
      alreadyUsed,
      rejected,
    };
  }
}

function cryptoRevision(tickets) {
  return require("crypto").createHash("sha256").update(tickets.map((t) => `${t.id}:${t.ticket_hash}`).join("|")).digest("hex");
}

module.exports = new CheckinService();
