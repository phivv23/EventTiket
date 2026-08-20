function assertPurchasePaymentMethod(runtime, paymentMethod) {
  if (runtime.secureMode && paymentMethod !== "PAYOS") {
    throw Object.assign(new Error("PayOS is the only payment provider enabled in secure mode"), { statusCode: 400 });
  }
  if (paymentMethod === "MOCK_BANK" && !runtime.allowMocks) {
    throw Object.assign(new Error("Mock payments are disabled"), { statusCode: 400 });
  }
  return true;
}

module.exports = { assertPurchasePaymentMethod };
