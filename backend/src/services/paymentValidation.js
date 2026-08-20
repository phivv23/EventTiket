const { createHttpError } = require("../utils/httpError");

function validatePaymentAgainstOrder(order, payment) {
  if (!new Set(["PENDING", "PAID"]).has(order.status)) throw createHttpError(400, "Payment order status is not payable", "PAYMENT_MISMATCH");
  if (!payment.transactionId) throw createHttpError(400, "Payment transaction ID is required", "PAYMENT_MISMATCH");
  if (payment.orderCode !== order.order_code) throw createHttpError(400, "Payment order code mismatch", "PAYMENT_MISMATCH");
  if (payment.currency !== "VND") throw createHttpError(400, "Payment currency mismatch", "PAYMENT_MISMATCH");
  if (!Number.isFinite(Number(payment.amount)) || Number(payment.amount) !== Number(order.final_amount)) {
    throw createHttpError(400, "Payment amount mismatch", "PAYMENT_MISMATCH");
  }
  if (!new Set(["PAID", "SUCCESS"]).has(payment.status)) throw createHttpError(400, "Payment status is not successful", "PAYMENT_MISMATCH");
  return true;
}

module.exports = { validatePaymentAgainstOrder };
