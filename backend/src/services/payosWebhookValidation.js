const { createHttpError } = require("../utils/httpError");

function normalizePayOSWebhookData(data = {}) {
  const providerOrderCode = data.orderCode ?? data.order_code;
  const transactionId = data.reference ?? data.paymentLinkId;
  const amount = Number(data.amount);
  const currency = String(data.currency || "VND").toUpperCase();
  const status = data.code === "00" ? "PAID" : String(data.status || "").toUpperCase();

  if (providerOrderCode === undefined || providerOrderCode === null || String(providerOrderCode).trim() === "") {
    throw createHttpError(400, "PayOS order code is required", "INVALID_PAYOS_WEBHOOK");
  }
  if (!transactionId || String(transactionId).trim() === "") {
    throw createHttpError(400, "PayOS transaction reference is required", "INVALID_PAYOS_WEBHOOK");
  }
  if (!Number.isFinite(amount) || amount <= 0) throw createHttpError(400, "PayOS amount is invalid", "INVALID_PAYOS_WEBHOOK");
  if (currency !== "VND") throw createHttpError(400, "PayOS currency mismatch", "INVALID_PAYOS_WEBHOOK");
  if (status !== "PAID") throw createHttpError(400, "PayOS payment status is not successful", "INVALID_PAYOS_WEBHOOK");

  return {
    providerOrderCode: String(providerOrderCode),
    transactionId: String(transactionId),
    amount,
    currency,
    status,
  };
}

module.exports = { normalizePayOSWebhookData };
