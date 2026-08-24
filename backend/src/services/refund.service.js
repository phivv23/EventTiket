const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");
const ledgerService = require("./ledger.service");
const lifecycleService = require("./orderLifecycle.service");
const { createHttpError } = require("../utils/httpError");

class RefundService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.ledgerService = options.ledgerService || ledgerService;
    this.lifecycleService = options.lifecycleService || lifecycleService;
  }

  async requestRefund({ orderId, amount, reason, requestedBy, requesterRole, idempotencyKey }) {
    if (!idempotencyKey) throw createHttpError(400, "Idempotency-Key is required", "IDEMPOTENCY_KEY_REQUIRED");
    if (!reason || reason.trim().length < 5) throw createHttpError(400, "Refund reason is required", "INVALID_REFUND");
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existingRefunds] = await connection.query(
        `SELECT r.id, r.order_id, r.requested_by, r.amount, r.reason, r.status, o.user_id
         FROM refunds r JOIN orders o ON o.id = r.order_id
         WHERE r.idempotency_key = ? FOR UPDATE`,
        [idempotencyKey]
      );
      if (existingRefunds.length) {
        const existing = existingRefunds[0];
        if (existing.order_id !== orderId
          || Number(existing.amount) !== Number(amount)
          || existing.reason !== reason.trim()) {
          throw createHttpError(409, "Idempotency key was already used with different refund data", "IDEMPOTENCY_CONFLICT");
        }
        if (requesterRole !== "ADMIN" && existing.user_id !== requestedBy) {
          throw createHttpError(403, "Refund order is not owned by this user", "REFUND_FORBIDDEN");
        }
        await connection.commit();
        return { refundId: existing.id, status: existing.status, idempotent: true };
      }
      const [orders] = await connection.query(
        `SELECT o.*, p.id AS payment_id, p.amount AS payment_amount, p.currency
         FROM orders o JOIN payments p ON p.order_id = o.id AND p.status = 'SUCCESS'
         WHERE o.id = ? ORDER BY p.created_at DESC LIMIT 1 FOR UPDATE`,
        [orderId]
      );
      if (!orders.length) throw createHttpError(404, "Paid order was not found", "ORDER_NOT_FOUND");
      const order = orders[0];
      if (requesterRole !== "ADMIN" && order.user_id !== requestedBy) {
        throw createHttpError(403, "Refund order is not owned by this user", "REFUND_FORBIDDEN");
      }
      if (!new Set(["PAID", "FULFILLING", "FULFILLED", "FULFILLMENT_FAILED"]).has(order.status)) {
        throw createHttpError(409, "Order is not refundable", "ORDER_NOT_REFUNDABLE");
      }
      const refundAmount = Number(amount);
      if (!Number.isFinite(refundAmount) || refundAmount !== Number(order.final_amount)) {
        throw createHttpError(400, "M2 supports full-order refunds only", "INVALID_REFUND_AMOUNT");
      }

      const [feeRows] = await connection.query(
        `SELECT COALESCE(SUM(CASE WHEN le.account_code = 'PLATFORM_FEE_REVENUE'
          AND le.direction = 'CREDIT' THEN le.amount ELSE 0 END), 0) AS original_fee
         FROM ledger_entries le JOIN ledger_transactions lt ON lt.id = le.ledger_transaction_id
         WHERE lt.order_id = ? AND lt.journal_type = 'CHARGE'`,
        [orderId]
      );
      const refundId = uuidv4();
      const [insert] = await connection.query(
        `INSERT IGNORE INTO refunds
         (id, idempotency_key, order_id, payment_id, amount, original_amount, original_fee,
          currency, reason, status, requested_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?)`,
        [
          refundId,
          idempotencyKey,
          order.id,
          order.payment_id,
          refundAmount,
          Number(order.payment_amount),
          Number(feeRows[0]?.original_fee || 0),
          order.currency || "VND",
          reason.trim(),
          requestedBy,
        ]
      );
      const [refunds] = await connection.query(
        "SELECT id, status, amount FROM refunds WHERE idempotency_key = ? FOR UPDATE",
        [idempotencyKey]
      );
      if (!refunds.length) throw new Error("Refund request could not be claimed");
      if (Number(insert.affectedRows) === 0) {
        await connection.commit();
        return { refundId: refunds[0].id, status: refunds[0].status, idempotent: true };
      }

      await this.lifecycleService.transition(connection, order, "REFUND_PENDING", {
        actorUserId: requestedBy,
        reason: "REFUND_REQUESTED",
        metadata: { refundId },
      });
      for (const table of ["rtbs", "rtts", "tickets"]) {
        const orderJoin = table === "rtbs"
          ? "order_id = ?"
          : table === "rtts"
            ? "rtb_id IN (SELECT id FROM rtbs WHERE order_id = ?)"
            : "rtt_id IN (SELECT id FROM rtts WHERE rtb_id IN (SELECT id FROM rtbs WHERE order_id = ?))";
        await connection.query(
          `UPDATE ${table} SET quarantined_at = NOW(), quarantine_reason = 'REFUND_PENDING' WHERE ${orderJoin}`,
          [order.id]
        );
      }
      await connection.commit();
      return { refundId: refunds[0].id, orderId: order.id, amount: refundAmount, status: "REQUESTED" };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async completeRefund({ refundId, approverId, providerReference }) {
    if (!providerReference || !providerReference.trim()) {
      throw createHttpError(400, "Provider reference is required", "REFUND_PROVIDER_REFERENCE_REQUIRED");
    }
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [refunds] = await connection.query(
        `SELECT r.*, o.status AS order_status, o.status_version
         FROM refunds r JOIN orders o ON o.id = r.order_id
         WHERE r.id = ? FOR UPDATE`,
        [refundId]
      );
      if (!refunds.length) throw createHttpError(404, "Refund was not found", "REFUND_NOT_FOUND");
      const refund = refunds[0];
      if (refund.status === "COMPLETED") {
        await connection.commit();
        return { refundId, status: "COMPLETED", idempotent: true };
      }
      if (!new Set(["REQUESTED", "APPROVED", "PENDING_PROVIDER"]).has(refund.status)) {
        throw createHttpError(409, "Refund cannot be completed from its current status", "INVALID_REFUND_STATUS");
      }

      await this.ledgerService.postRefund(connection, {
        orderId: refund.order_id,
        refundId: refund.id,
        amount: Number(refund.amount),
        originalAmount: Number(refund.original_amount),
        originalFee: Number(refund.original_fee),
        currency: refund.currency,
      });
      await connection.query(
        `UPDATE refunds SET status = 'COMPLETED', approved_by = ?, approved_at = COALESCE(approved_at, NOW()),
         provider_reference = ?, completed_at = NOW() WHERE id = ?`,
        [approverId, providerReference.trim(), refund.id]
      );
      await this.lifecycleService.transition(connection, {
        id: refund.order_id,
        status: refund.order_status,
        status_version: refund.status_version,
      }, "REFUNDED", { actorUserId: approverId, reason: "PROVIDER_REFUND_CONFIRMED" });
      await connection.query("UPDATE rtbs SET status = 'REFUNDED' WHERE order_id = ?", [refund.order_id]);
      await connection.query(
        "UPDATE rtts SET status = 'CANCELLED' WHERE rtb_id IN (SELECT id FROM rtbs WHERE order_id = ?)",
        [refund.order_id]
      );
      await connection.query(
        `UPDATE tickets SET status = 'REVOKED' WHERE rtt_id IN
         (SELECT id FROM rtts WHERE rtb_id IN (SELECT id FROM rtbs WHERE order_id = ?))`,
        [refund.order_id]
      );
      await connection.commit();
      return { refundId: refund.id, orderId: refund.order_id, status: "COMPLETED" };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = new RefundService();
module.exports.RefundService = RefundService;
