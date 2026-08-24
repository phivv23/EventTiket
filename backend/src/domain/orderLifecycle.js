const { createHttpError } = require("../utils/httpError");

const ORDER_TRANSITIONS = Object.freeze({
  PENDING_PAYMENT: new Set(["PAID", "CANCELLED", "EXPIRED", "FAILED"]),
  PAID: new Set(["FULFILLING", "REFUND_PENDING", "FAILED"]),
  FULFILLING: new Set(["FULFILLED", "FULFILLMENT_FAILED", "REFUND_PENDING"]),
  FULFILLMENT_FAILED: new Set(["FULFILLING", "REFUND_PENDING", "FAILED"]),
  FULFILLED: new Set(["REFUND_PENDING"]),
  REFUND_PENDING: new Set(["REFUNDED", "REFUND_FAILED"]),
  REFUND_FAILED: new Set(["REFUND_PENDING"]),
  CANCELLED: new Set(),
  EXPIRED: new Set(),
  FAILED: new Set(),
  REFUNDED: new Set(),
});

const TERMINAL_ORDER_STATUSES = new Set(["FULFILLED", "CANCELLED", "EXPIRED", "FAILED", "REFUNDED"]);

function assertOrderTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return;
  const allowed = ORDER_TRANSITIONS[fromStatus];
  if (!allowed || !allowed.has(toStatus)) {
    throw createHttpError(
      409,
      `Order cannot transition from ${fromStatus} to ${toStatus}`,
      "INVALID_ORDER_TRANSITION"
    );
  }
}

function isTerminalOrderStatus(status) {
  return TERMINAL_ORDER_STATUSES.has(status);
}

module.exports = { ORDER_TRANSITIONS, assertOrderTransition, isTerminalOrderStatus };
