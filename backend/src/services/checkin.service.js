const crypto = require("node:crypto");
const { v4: uuidv4 } = require("uuid");
const defaultPool = require("../config/database");
const logger = require("../utils/logger");
const {
  verifyDynamicQRPayload,
  signOfflineCatalog,
  getPublicKeyInfo,
} = require("../qr/qr.generator");
const {
  hashCanonical,
  hashSignedQr,
  validateCatalogEnvelope,
  validateOfflineReceipt,
} = require("../domain/checkinSecurity");

function serviceError(statusCode, code, message) {
  return Object.assign(new Error(message), { statusCode, code });
}

function asJson(value) {
  if (!value) return null;
  return typeof value === "string" ? JSON.parse(value) : value;
}

function parseQr(qrPayload) {
  try {
    return typeof qrPayload === "string" ? JSON.parse(qrPayload) : qrPayload;
  } catch (_) {
    return null;
  }
}

class CheckinService {
  constructor(options = {}) {
    this.pool = options.pool || defaultPool;
    this.verifyQr = options.verifyQr || verifyDynamicQRPayload;
    this.signCatalog = options.signCatalog || signOfflineCatalog;
    this.serverPublicKey = options.serverPublicKey || getPublicKeyInfo().publicKey;
    this.now = options.now || (() => new Date());
    this.launchPolicy = options.launchPolicy || require("../release/launchPolicy");
  }

  async getActiveUser(userId, db = this.pool) {
    const [users] = await db.query("SELECT id, role FROM users WHERE id = ? AND status = 'ACTIVE'", [userId]);
    if (!users.length) throw serviceError(403, "STAFF_INACTIVE", "Staff account is inactive");
    return users[0];
  }

  async assertDeviceActive(deviceId, db = this.pool, { lock = false } = {}) {
    const [devices] = await db.query(
      `SELECT * FROM scanner_devices WHERE id = ? ${lock ? "FOR UPDATE" : ""}`,
      [deviceId]
    );
    if (!devices.length || devices[0].status !== "ACTIVE" || !devices[0].public_key_pem) {
      throw serviceError(403, "SCANNER_NOT_ACTIVE", "Scanner device is not provisioned or has been revoked");
    }
    return devices[0];
  }

  async assertGateAccess(userId, eventId, gateId, deviceId, db = this.pool) {
    if (!deviceId) throw serviceError(400, "DEVICE_REQUIRED", "Scanner device is required");
    const user = await this.getActiveUser(userId, db);
    await this.assertDeviceActive(deviceId, db);
    if (user.role === "ADMIN") return user;
    if (user.role === "ORGANIZER") {
      const [events] = await db.query("SELECT id FROM events WHERE id = ? AND organizer_id = ?", [eventId, userId]);
      if (events.length) return user;
    }
    const [assignments] = await db.query(
      `SELECT id FROM staff_gate_assignments WHERE staff_id = ? AND event_id = ? AND gate_id = ?
       AND device_id = ? AND active = 1 LIMIT 1`,
      [userId, eventId, gateId, deviceId]
    );
    if (!assignments.length) throw serviceError(403, "GATE_ASSIGNMENT_REQUIRED", "Staff is not assigned to this event, gate and device");
    return user;
  }

  async authorizeOrganizer(actorUserId, eventId, db) {
    const actor = await this.getActiveUser(actorUserId, db);
    if (actor.role === "ADMIN") return actor;
    if (actor.role !== "ORGANIZER") throw serviceError(403, "DEVICE_ADMIN_REQUIRED", "Only an admin or owning organizer can manage scanners");
    const [events] = await db.query("SELECT id FROM events WHERE id = ? AND organizer_id = ?", [eventId, actorUserId]);
    if (!events.length) throw serviceError(403, "EVENT_OWNERSHIP_REQUIRED", "Organizer does not own this event");
    return actor;
  }

  validateDevicePublicKey(publicKey) {
    try {
      const key = crypto.createPublicKey(publicKey);
      if (key.asymmetricKeyType !== "ed25519") throw new Error("wrong key type");
      return key.export({ type: "spki", format: "pem" }).toString();
    } catch (_) {
      throw serviceError(400, "DEVICE_KEY_INVALID", "Scanner public key must be a valid Ed25519 SPKI PEM");
    }
  }

  async provisionDevice(actorUserId, input) {
    const publicKey = this.validateDevicePublicKey(input.publicKey);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const actor = await this.authorizeOrganizer(actorUserId, input.eventId, connection);
      const [staff] = await connection.query("SELECT id, role, status FROM users WHERE id = ? FOR UPDATE", [input.staffId]);
      if (!staff.length || staff[0].status !== "ACTIVE" || !new Set(["STAFF", "ORGANIZER", "ADMIN"]).has(staff[0].role)) {
        throw serviceError(400, "SCANNER_STAFF_INVALID", "Assigned scanner user must be active staff");
      }
      const [existing] = await connection.query("SELECT id, public_key_pem, status FROM scanner_devices WHERE id = ? FOR UPDATE", [input.deviceId]);
      if (existing.length && existing[0].public_key_pem && existing[0].public_key_pem.trim() !== publicKey.trim()) {
        throw serviceError(409, "DEVICE_KEY_CONFLICT", "Device ID is already bound to another public key");
      }
      if (existing.length && actor.role === "ORGANIZER") {
        const [foreignAssignments] = await connection.query(
          `SELECT a.id FROM staff_gate_assignments a
           JOIN events e ON e.id = a.event_id
           WHERE a.device_id = ? AND a.active = 1 AND e.organizer_id <> ? LIMIT 1`,
          [input.deviceId, actorUserId]
        );
        if (foreignAssignments.length) {
          throw serviceError(403, "DEVICE_OWNERSHIP_CONFLICT", "Scanner device is already assigned to another organizer");
        }
      }
      await connection.query(
        `INSERT INTO scanner_devices (id, name, status, public_key_pem, key_algorithm, provisioned_by, revoked_at, last_sequence)
         VALUES (?, ?, 'ACTIVE', ?, 'Ed25519', ?, NULL, 0)
         ON DUPLICATE KEY UPDATE name = VALUES(name), status = 'ACTIVE', public_key_pem = VALUES(public_key_pem),
           key_algorithm = 'Ed25519', provisioned_by = VALUES(provisioned_by), revoked_at = NULL`,
        [input.deviceId, input.name, publicKey, actorUserId]
      );
      await connection.query(
        `INSERT INTO staff_gate_assignments (id, staff_id, event_id, gate_id, device_id, active)
         VALUES (?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE device_id = VALUES(device_id), active = 1`,
        [uuidv4(), input.staffId, input.eventId, input.gateId, input.deviceId]
      );
      await connection.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, after_state, request_id, ip_address)
         VALUES (UUID(), ?, 'SCANNER_PROVISIONED', 'SCANNER_DEVICE', ?, ?, ?, ?)`,
        [actorUserId, input.deviceId, JSON.stringify({ staffId: input.staffId, eventId: input.eventId, gateId: input.gateId, keyAlgorithm: "Ed25519" }), input.correlationId || null, input.ipAddress || null]
      );
      await connection.commit();
      return { deviceId: input.deviceId, staffId: input.staffId, eventId: input.eventId, gateId: input.gateId, status: "ACTIVE" };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async revokeDevice(actorUserId, deviceId, context = {}) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [assignments] = await connection.query(
        `SELECT a.event_id, e.organizer_id FROM staff_gate_assignments a
         JOIN events e ON e.id = a.event_id WHERE a.device_id = ? FOR UPDATE`,
        [deviceId]
      );
      if (!assignments.length) throw serviceError(404, "SCANNER_NOT_FOUND", "Scanner device was not found");
      const actor = await this.getActiveUser(actorUserId, connection);
      if (actor.role !== "ADMIN") {
        if (actor.role !== "ORGANIZER" || assignments.some((assignment) => assignment.organizer_id !== actorUserId)) {
          throw serviceError(403, "DEVICE_OWNERSHIP_CONFLICT", "Scanner device is assigned outside this organizer's events");
        }
      }
      await connection.query("UPDATE scanner_devices SET status = 'REVOKED', revoked_at = NOW() WHERE id = ?", [deviceId]);
      await connection.query("UPDATE staff_gate_assignments SET active = 0 WHERE device_id = ?", [deviceId]);
      await connection.query("UPDATE offline_catalogs SET status = 'REVOKED' WHERE device_id = ? AND status = 'ACTIVE'", [deviceId]);
      await connection.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, after_state, request_id, ip_address)
         VALUES (UUID(), ?, 'SCANNER_REVOKED', 'SCANNER_DEVICE', ?, ?, ?, ?)`,
        [actorUserId, deviceId, JSON.stringify({ status: "REVOKED" }), context.correlationId || null, context.ipAddress || null]
      );
      await connection.commit();
      return { deviceId, status: "REVOKED" };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  async getAssignments(userId) {
    const user = await this.getActiveUser(userId);
    let where = "a.staff_id = ?";
    const params = [userId];
    if (user.role === "ADMIN") { where = "1=1"; params.length = 0; }
    if (user.role === "ORGANIZER") { where = "e.organizer_id = ?"; }
    const [rows] = await this.pool.query(
      `SELECT a.event_id AS eventId, e.name AS eventName, a.gate_id AS gateId, a.device_id AS deviceId,
              d.name AS deviceName, d.status AS deviceStatus, a.active
       FROM staff_gate_assignments a JOIN events e ON e.id = a.event_id
       LEFT JOIN scanner_devices d ON d.id = a.device_id WHERE ${where}
       ORDER BY e.start_at, a.gate_id`,
      params
    );
    return rows;
  }

  async claimAttempt(input) {
    try {
      await this.pool.query(
        `INSERT INTO checkin_attempts
         (id, scan_id, ticket_id, event_id, gate_id, device_id, staff_id, source, result, qr_hash, correlation_id, scanned_at)
         VALUES (UUID(), ?, NULL, NULL, ?, ?, ?, ?, 'PROCESSING', ?, ?, ?)`,
        [input.scanId, input.gateId, input.deviceId || null, input.staffId, input.source, input.qrHash || null, input.correlationId || null, input.scannedAt]
      );
      return null;
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      const [rows] = await this.pool.query("SELECT result, response_payload FROM checkin_attempts WHERE scan_id = ?", [input.scanId]);
      if (rows[0]?.response_payload) return asJson(rows[0].response_payload);
      throw serviceError(409, "SCAN_IN_PROGRESS", "This scan is already being processed");
    }
  }

  async finalizeAttempt(db, scanId, outcome, metadata = {}) {
    await db.query(
      `UPDATE checkin_attempts SET ticket_id = ?, event_id = ?, result = ?, reason_code = ?, reason = ?, response_payload = ?
       WHERE scan_id = ?`,
      [metadata.ticketId || null, metadata.eventId || null, outcome.result, outcome.reasonCode || null, outcome.reason || null, JSON.stringify(outcome), scanId]
    );
  }

  rejected(reasonCode, reason, extra = {}) {
    return { success: false, result: "REJECTED", reasonCode, reason, ...extra };
  }

  async failClaimedAttempt(scanId, metadata = {}) {
    const outcome = this.rejected("CHECKIN_PROCESSING_FAILED", "Check-in could not be completed");
    await this.finalizeAttempt(this.pool, scanId, outcome, metadata);
  }

  async scanAndVerify(staffUserId, { qrPayload, gateId, deviceId, scanId, correlationId }) {
    const parsedPayload = parseQr(qrPayload);
    const qrHash = parsedPayload ? hashSignedQr(parsedPayload) : null;
    const scannedAt = this.now();
    const existing = await this.claimAttempt({ scanId, gateId, deviceId, staffId: staffUserId, source: "ONLINE", qrHash, correlationId, scannedAt });
    if (existing) return existing;

    let preflight;
    try {
      preflight = await this.verifyQr(parsedPayload, { consumeNonce: false, gateId });
    } catch (error) {
      await this.failClaimedAttempt(scanId);
      throw error;
    }
    if (!preflight.valid) {
      const outcome = this.rejected(preflight.reasonCode || "QR_INVALID", preflight.reason);
      await this.finalizeAttempt(this.pool, scanId, outcome);
      return outcome;
    }
    try {
      this.launchPolicy.assertEvent(preflight.eventId, "online_checkin");
      await this.assertGateAccess(staffUserId, preflight.eventId, gateId, deviceId);
    } catch (error) {
      const outcome = this.rejected(error.code || "GATE_ACCESS_DENIED", error.message);
      await this.finalizeAttempt(this.pool, scanId, outcome, { ticketId: preflight.ticketId, eventId: preflight.eventId });
      return outcome;
    }
    let consumed;
    try {
      consumed = await this.verifyQr(parsedPayload, { consumeNonce: true, gateId });
    } catch (error) {
      await this.failClaimedAttempt(scanId, { ticketId: preflight.ticketId, eventId: preflight.eventId });
      throw error;
    }
    if (!consumed.valid) {
      const outcome = this.rejected(consumed.reasonCode || "QR_REPLAYED", consumed.reason);
      await this.finalizeAttempt(this.pool, scanId, outcome, { ticketId: preflight.ticketId, eventId: preflight.eventId });
      return outcome;
    }

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [tickets] = await connection.query(
        `SELECT t.*, e.name AS event_name FROM tickets t JOIN events e ON e.id = t.event_id
         WHERE t.id = ? FOR UPDATE`,
        [consumed.ticketId]
      );
      if (!tickets.length || tickets[0].event_id !== consumed.eventId) {
        const outcome = this.rejected("TICKET_NOT_FOUND", "Ticket was not found for the signed event");
        await this.finalizeAttempt(connection, scanId, outcome);
        await connection.commit();
        return outcome;
      }
      const ticket = tickets[0];
      if (ticket.status !== "ACTIVE") {
        const reasonCode = ticket.status === "USED" ? "TICKET_ALREADY_USED" : "TICKET_NOT_ACTIVE";
        const outcome = this.rejected(reasonCode, ticket.status === "USED" ? "Ticket has already been used" : `Ticket is not active (${ticket.status})`, { ticketCode: ticket.ticket_code });
        await connection.query(
          `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, reason, scanned_at)
           VALUES (UUID(), ?, ?, ?, ?, 0, 'REJECTED', ?, ?)`,
          [ticket.id, ticket.event_id, gateId, staffUserId, outcome.reason, scannedAt]
        );
        await this.finalizeAttempt(connection, scanId, outcome, { ticketId: ticket.id, eventId: ticket.event_id });
        await connection.commit();
        return outcome;
      }

      await connection.query("UPDATE tickets SET status = 'USED', used_at = ? WHERE id = ?", [scannedAt, ticket.id]);
      const checkinId = uuidv4();
      await connection.query(
        `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, scanned_at)
         VALUES (?, ?, ?, ?, ?, 0, 'SUCCESS', ?)`,
        [checkinId, ticket.id, ticket.event_id, gateId, staffUserId, scannedAt]
      );
      await connection.query(
        `INSERT INTO outbox_events (id, event_key, aggregate_type, aggregate_id, event_type, payload, status)
         VALUES (UUID(), ?, 'TICKET', ?, 'MARK_TICKET_USED', ?, 'PENDING')`,
        [`MARK_TICKET_USED:${scanId}`, ticket.id, JSON.stringify({ ticketId: ticket.id, ticketHash: ticket.ticket_hash, gateId, scanId, deviceId })]
      );
      const outcome = {
        success: true, result: "SUCCESS", ticketCode: ticket.ticket_code,
        attendeeName: ticket.attendee_name, eventName: ticket.event_name, gateId,
        deviceId, scanId, scannedAt: scannedAt.toISOString(),
      };
      await this.finalizeAttempt(connection, scanId, outcome, { ticketId: ticket.id, eventId: ticket.event_id });
      await connection.query("UPDATE scanner_devices SET last_seen_at = NOW(), last_scanned_at = ? WHERE id = ?", [scannedAt, deviceId]);
      await connection.commit();
      return outcome;
    } catch (error) {
      await connection.rollback();
      await this.failClaimedAttempt(scanId, { ticketId: consumed.ticketId, eventId: consumed.eventId });
      throw error;
    } finally { connection.release(); }
  }

  async scopedWhere(userId, alias = "c") {
    const user = await this.getActiveUser(userId);
    if (user.role === "ADMIN") return { clause: "1=1", params: [] };
    if (user.role === "ORGANIZER") return { clause: "e.organizer_id = ?", params: [userId] };
    return {
      clause: `EXISTS (SELECT 1 FROM staff_gate_assignments a WHERE a.staff_id = ? AND a.event_id = ${alias}.event_id AND a.gate_id = ${alias}.gate_id AND a.active = 1)`,
      params: [userId],
    };
  }

  async getRecentCheckins(userId) {
    const scope = await this.scopedWhere(userId, "c");
    const [rows] = await this.pool.query(
      `SELECT c.*, t.ticket_code, t.attendee_name, e.name AS event_name, u.full_name AS staff_name
       FROM checkins c LEFT JOIN tickets t ON c.ticket_id = t.id LEFT JOIN events e ON c.event_id = e.id
       LEFT JOIN users u ON c.staff_id = u.id WHERE ${scope.clause}
       ORDER BY c.scanned_at DESC LIMIT 50`,
      scope.params
    );
    return rows;
  }

  async getCheckinStats(userId) {
    const scope = await this.scopedWhere(userId, "ca");
    const [rows] = await this.pool.query(
      `SELECT COUNT(*) AS total,
        SUM(CASE WHEN ca.result='SUCCESS' THEN 1 ELSE 0 END) AS success_count,
        SUM(CASE WHEN ca.result IN ('REJECTED','CONFLICT') THEN 1 ELSE 0 END) AS rejected_count
       FROM checkin_attempts ca LEFT JOIN events e ON e.id = ca.event_id WHERE ${scope.clause} AND ca.result <> 'PROCESSING'`,
      scope.params
    );
    return { totalScans: Number(rows[0]?.total || 0), successCount: Number(rows[0]?.success_count || 0), rejectedCount: Number(rows[0]?.rejected_count || 0), gateBreakdown: [] };
  }

  async getEventOfflineCatalog(staffUserId, eventId, gateId, deviceId) {
    this.launchPolicy.assertOfflineCheckin(eventId);
    await this.assertGateAccess(staffUserId, eventId, gateId, deviceId);
    const [tickets] = await this.pool.query(
      `SELECT id, ticket_code, ticket_hash, status FROM tickets
       WHERE event_id = ? AND status = 'ACTIVE' ORDER BY id`,
      [eventId]
    );
    const issuedAt = this.now();
    const expiresAt = new Date(issuedAt.getTime() + 4 * 60 * 60 * 1000);
    const ticketSnapshot = tickets.map((ticket) => ({ id: ticket.id, code: ticket.ticket_code, hash: ticket.ticket_hash }));
    const revision = hashCanonical({ eventId, gateId, deviceId, issuedAt: issuedAt.toISOString(), tickets: ticketSnapshot });
    const catalog = this.signCatalog({
      eventId, gateId, deviceId, revision,
      issuedAt: issuedAt.toISOString(), expiresAt: expiresAt.toISOString(),
      ticketCount: ticketSnapshot.length, tickets: ticketSnapshot,
    });
    const catalogHash = hashCanonical(catalog);
    await this.pool.query(
      `INSERT INTO offline_catalogs
       (id, revision, event_id, gate_id, device_id, catalog_hash, signed_payload, issued_at, expires_at, status)
       VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
      [revision, eventId, gateId, deviceId, catalogHash, JSON.stringify(catalog), issuedAt, expiresAt]
    );
    return catalog;
  }

  async persistOfflineOutcome(connection, { scan, staffUserId, result, reasonCode, reason, response, ticketExists = false, correlationId }) {
    await connection.query(
      `INSERT INTO offline_scan_receipts
       (scan_id, device_id, ticket_id, event_id, gate_id, result, scanned_at, catalog_revision, sequence, qr_hash, device_signature, correlation_id, reason_code, response_payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [scan.scanId, scan.deviceId, scan.ticketId, scan.eventId, scan.gateId, result, new Date(scan.scannedAt), scan.catalogRevision, scan.sequence, scan.qrHash, scan.deviceSignature, correlationId || null, reasonCode || null, JSON.stringify(response)]
    );
    await connection.query(
      `INSERT INTO checkin_attempts
       (id, scan_id, ticket_id, event_id, gate_id, device_id, staff_id, source, result, reason_code, reason, qr_hash, correlation_id, response_payload, scanned_at)
       VALUES (UUID(), ?, ?, ?, ?, ?, ?, 'OFFLINE', ?, ?, ?, ?, ?, ?, ?)`,
      [scan.scanId, ticketExists ? scan.ticketId : null, scan.eventId, scan.gateId, scan.deviceId, staffUserId, result, reasonCode || null, reason || null, scan.qrHash, correlationId || null, JSON.stringify(response), new Date(scan.scannedAt)]
    );
  }

  async syncOneOffline(staffUserId, scan, { deviceId, catalog, correlationId }) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      // Do not gap-lock a missing receipt. Concurrent gates otherwise deadlock by
      // holding the receipt supremum while waiting for the same ticket row.
      // The unique scan_id constraint is the claim; a losing duplicate reads the
      // committed response in the ER_DUP_ENTRY handler below.
      const [duplicates] = await connection.query("SELECT result, response_payload FROM offline_scan_receipts WHERE scan_id = ?", [scan.scanId]);
      if (duplicates.length) {
        await connection.commit();
        return asJson(duplicates[0].response_payload) || { scanId: scan.scanId, result: duplicates[0].result, idempotent: true };
      }
      const device = await this.assertDeviceActive(deviceId, connection, { lock: true });
      await this.assertGateAccess(staffUserId, catalog.eventId, catalog.gateId, deviceId, connection);
      const verifiedCatalog = validateCatalogEnvelope(catalog, {
        serverPublicKey: this.serverPublicKey, eventId: catalog.eventId, gateId: catalog.gateId, deviceId,
      });
      const [catalogRows] = await connection.query(
        `SELECT catalog_hash, status FROM offline_catalogs
         WHERE event_id = ? AND gate_id = ? AND device_id = ? AND revision = ? FOR UPDATE`,
        [catalog.eventId, catalog.gateId, deviceId, catalog.revision]
      );
      if (!catalogRows.length || catalogRows[0].status === "REVOKED" || catalogRows[0].catalog_hash !== verifiedCatalog.catalogHash) {
        throw serviceError(400, "CATALOG_EVIDENCE_MISMATCH", "Catalog does not match server-issued evidence");
      }
      const normalizedScan = { ...scan, deviceId, qrPayload: parseQr(scan.qrPayload) };
      const receipt = validateOfflineReceipt(normalizedScan, {
        devicePublicKey: device.public_key_pem, catalog: verifiedCatalog,
        previousSequence: device.last_sequence, now: this.now(), clockSkewMs: 300000,
      });
      await connection.query("UPDATE scanner_devices SET last_sequence = ?, last_seen_at = NOW(), last_scanned_at = ? WHERE id = ?", [receipt.sequence, new Date(receipt.scannedAt), deviceId]);

      const qrVerification = await this.verifyQr(normalizedScan.qrPayload, { consumeNonce: false, atTime: new Date(receipt.scannedAt), gateId: scan.gateId });
      if (!qrVerification.valid || qrVerification.ticketId !== scan.ticketId || qrVerification.eventId !== scan.eventId) {
        const response = { scanId: scan.scanId, result: "REJECTED", reasonCode: qrVerification.reasonCode || "QR_RECEIPT_MISMATCH", reason: qrVerification.reason || "QR does not match the signed receipt" };
        await this.persistOfflineOutcome(connection, { scan, staffUserId, result: "REJECTED", reasonCode: response.reasonCode, reason: response.reason, response, correlationId });
        await connection.commit();
        return response;
      }

      const [tickets] = await connection.query("SELECT * FROM tickets WHERE id = ? AND event_id = ? FOR UPDATE", [scan.ticketId, scan.eventId]);
      if (!tickets.length) {
        const response = { scanId: scan.scanId, result: "REJECTED", reasonCode: "TICKET_NOT_FOUND", reason: "Ticket was not found" };
        await this.persistOfflineOutcome(connection, { scan, staffUserId, result: "REJECTED", reasonCode: response.reasonCode, reason: response.reason, response, correlationId });
        await connection.commit();
        return response;
      }
      const ticket = tickets[0];
      if (ticket.status !== "ACTIVE") {
        const response = { scanId: scan.scanId, result: "CONFLICT", reasonCode: "TICKET_ALREADY_USED", reason: "Another gate already accepted this ticket" };
        await connection.query(
          `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, reason, scanned_at)
           VALUES (UUID(), ?, ?, ?, ?, 1, 'REJECTED', ?, ?)`,
          [ticket.id, ticket.event_id, scan.gateId, staffUserId, response.reason, new Date(scan.scannedAt)]
        );
        await this.persistOfflineOutcome(connection, { scan, staffUserId, result: "CONFLICT", reasonCode: response.reasonCode, reason: response.reason, response, ticketExists: true, correlationId });
        await connection.query(
          `INSERT INTO operational_issues (id, issue_key, issue_type, severity, entity_type, entity_id, status, details)
           VALUES (UUID(), ?, 'CHECKIN_CONFLICT', 'CRITICAL', 'TICKET', ?, 'OPEN', ?)
           ON DUPLICATE KEY UPDATE details = VALUES(details), detected_at = NOW(), status = 'OPEN'`,
          [`CHECKIN_CONFLICT:${ticket.id}`, ticket.id, JSON.stringify({ scanId: scan.scanId, deviceId, gateId: scan.gateId, firstUsedAt: ticket.used_at })]
        );
        await connection.commit();
        return response;
      }

      await connection.query("UPDATE tickets SET status = 'USED', used_at = ? WHERE id = ?", [new Date(scan.scannedAt), ticket.id]);
      const checkinId = uuidv4();
      await connection.query(
        `INSERT INTO checkins (id, ticket_id, event_id, gate_id, staff_id, is_offline_sync, result, scanned_at)
         VALUES (?, ?, ?, ?, ?, 1, 'SUCCESS', ?)`,
        [checkinId, ticket.id, ticket.event_id, scan.gateId, staffUserId, new Date(scan.scannedAt)]
      );
      await connection.query(
        `INSERT INTO outbox_events (id, event_key, aggregate_type, aggregate_id, event_type, payload, status)
         VALUES (UUID(), ?, 'TICKET', ?, 'MARK_TICKET_USED', ?, 'PENDING')`,
        [`MARK_TICKET_USED:${scan.scanId}`, ticket.id, JSON.stringify({ ticketId: ticket.id, ticketHash: ticket.ticket_hash, gateId: scan.gateId, scanId: scan.scanId, deviceId })]
      );
      const response = { scanId: scan.scanId, result: "SUCCESS", ticketCode: ticket.ticket_code };
      await this.persistOfflineOutcome(connection, { scan, staffUserId, result: "SUCCESS", response, ticketExists: true, correlationId });
      await connection.commit();
      return response;
    } catch (error) {
      await connection.rollback();
      if (error.code === "ER_DUP_ENTRY") {
        const [duplicates] = await this.pool.query(
          "SELECT result, response_payload FROM offline_scan_receipts WHERE scan_id = ?",
          [scan.scanId]
        );
        if (duplicates[0]) {
          return asJson(duplicates[0].response_payload) || {
            scanId: scan.scanId,
            result: duplicates[0].result,
            idempotent: true,
          };
        }
      }
      throw error;
    } finally { connection.release(); }
  }

  async recordOfflineRejection(staffUserId, scan, { deviceId, catalog, correlationId }, outcome) {
    // Invalid signatures and malformed receipts are evidence too. Resolve only
    // trusted foreign keys; the presented identifiers remain in response_payload
    // without allowing attacker-controlled values to break the audit insert.
    try {
      const [deviceRows] = deviceId
        ? await this.pool.query("SELECT id FROM scanner_devices WHERE id = ?", [deviceId])
        : [[]];
      const eventId = scan.eventId || catalog?.eventId || null;
      const [eventRows] = eventId
        ? await this.pool.query("SELECT id FROM events WHERE id = ?", [eventId])
        : [[]];
      await this.pool.query(
        `INSERT IGNORE INTO checkin_attempts
         (id, scan_id, ticket_id, event_id, gate_id, device_id, staff_id, source, result,
          reason_code, reason, qr_hash, correlation_id, response_payload, scanned_at)
         VALUES (UUID(), ?, NULL, ?, ?, ?, ?, 'OFFLINE', 'REJECTED', ?, ?, ?, ?, ?, ?)`,
        [
          scan.scanId,
          eventRows[0]?.id || null,
          scan.gateId || catalog?.gateId || "UNKNOWN",
          deviceRows[0]?.id || null,
          staffUserId,
          outcome.reasonCode,
          outcome.reason,
          /^[a-f0-9]{64}$/i.test(scan.qrHash || "") ? scan.qrHash : null,
          correlationId || null,
          JSON.stringify({ ...outcome, presentedDeviceId: deviceId || null }),
          Number.isFinite(new Date(scan.scannedAt).getTime()) ? new Date(scan.scannedAt) : this.now(),
        ]
      );
    } catch (auditError) {
      // The original sync result must remain deterministic even if the audit DB
      // is unavailable. Infrastructure monitoring captures the failed query.
      logger.error("Failed to persist rejected offline check-in evidence", {
        scanId: scan.scanId,
        correlationId: correlationId || null,
        errorCode: auditError.code || "AUDIT_WRITE_FAILED",
      });
    }
  }

  async syncOfflineCheckins(staffUserId, { scans = [], deviceId, catalog, correlationId }) {
    if (!Array.isArray(scans) || !scans.length) return { totalReceived: 0, processedSuccess: 0, alreadyUsed: 0, rejected: 0, results: [] };
    if (!catalog || catalog.deviceId !== deviceId) throw serviceError(400, "CATALOG_DEVICE_MISMATCH", "Catalog does not belong to this scanner");
    this.launchPolicy.assertOfflineCheckin(catalog.eventId);
    const ordered = [...scans].sort((left, right) => Number(left.sequence) - Number(right.sequence));
    const results = [];
    for (const scan of ordered) {
      try {
        results.push(await this.syncOneOffline(staffUserId, scan, { deviceId, catalog, correlationId }));
      } catch (error) {
        const internalError = String(error.code || "").startsWith("ER_");
        const outcome = {
          scanId: scan.scanId,
          result: "REJECTED",
          reasonCode: internalError ? "OFFLINE_SYNC_FAILED" : (error.code || "OFFLINE_SYNC_FAILED"),
          reason: internalError ? "Offline scan could not be synchronized" : error.message,
        };
        await this.recordOfflineRejection(staffUserId, scan, { deviceId, catalog, correlationId }, outcome);
        results.push(outcome);
      }
    }
    return {
      totalReceived: scans.length,
      processedSuccess: results.filter((item) => item.result === "SUCCESS").length,
      alreadyUsed: results.filter((item) => item.result === "CONFLICT").length,
      rejected: results.filter((item) => item.result === "REJECTED").length,
      results,
    };
  }
}

const checkinService = new CheckinService();
module.exports = checkinService;
module.exports.CheckinService = CheckinService;
