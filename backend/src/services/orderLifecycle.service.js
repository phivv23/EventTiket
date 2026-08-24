const { v4: uuidv4 } = require("uuid");
const { assertOrderTransition } = require("../domain/orderLifecycle");
const { createHttpError } = require("../utils/httpError");

class OrderLifecycleService {
  async transition(connection, order, toStatus, options = {}) {
    const fromStatus = order.status;
    assertOrderTransition(fromStatus, toStatus);
    if (fromStatus === toStatus) return { ...order };
    const version = Number(order.status_version || 0);
    const [result] = await connection.query(
      `UPDATE orders SET status = ?, status_version = status_version + 1,
       paid_at = CASE WHEN ? = 'PAID' THEN COALESCE(paid_at, NOW()) ELSE paid_at END,
       fulfilling_at = CASE WHEN ? = 'FULFILLING' THEN COALESCE(fulfilling_at, NOW()) ELSE fulfilling_at END,
       fulfilled_at = CASE WHEN ? = 'FULFILLED' THEN COALESCE(fulfilled_at, NOW()) ELSE fulfilled_at END,
       cancelled_at = CASE WHEN ? IN ('CANCELLED','EXPIRED') THEN COALESCE(cancelled_at, NOW()) ELSE cancelled_at END,
       failure_code = CASE WHEN ? IN ('FAILED','FULFILLMENT_FAILED','REFUND_FAILED') THEN ? ELSE failure_code END
       WHERE id = ? AND status = ? AND status_version = ?`,
      [
        toStatus,
        toStatus,
        toStatus,
        toStatus,
        toStatus,
        toStatus,
        options.failureCode || null,
        order.id,
        fromStatus,
        version,
      ]
    );
    if (Number(result.affectedRows) !== 1) {
      throw createHttpError(409, "Order was modified by another operation", "ORDER_CONCURRENT_MODIFICATION");
    }
    await connection.query(
      `INSERT INTO order_status_history
       (id, order_id, from_status, to_status, actor_user_id, reason, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        uuidv4(),
        order.id,
        fromStatus,
        toStatus,
        options.actorUserId || null,
        options.reason || null,
        options.metadata ? JSON.stringify(options.metadata) : null,
      ]
    );
    return { ...order, status: toStatus, status_version: version + 1 };
  }
}

module.exports = new OrderLifecycleService();
module.exports.OrderLifecycleService = OrderLifecycleService;
