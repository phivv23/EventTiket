function validatePaymentAgainstOrder(order, payment) {
  if (!payment.transactionId) throw new Error("Payment transaction ID is required");
  if (payment.orderCode !== order.order_code) throw new Error("Payment order code mismatch");
  if (payment.currency !== "VND") throw new Error("Payment currency mismatch");
  if (!Number.isFinite(Number(payment.amount)) || Number(payment.amount) !== Number(order.final_amount)) {
    throw new Error("Payment amount mismatch");
  }
  if (!new Set(["PAID", "SUCCESS"]).has(payment.status)) throw new Error("Payment status is not successful");
  return true;
}

module.exports = { validatePaymentAgainstOrder };
