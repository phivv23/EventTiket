const RESALE_TRANSITIONS = Object.freeze({
  PAYMENT_PENDING: new Set(["PAID", "EXPIRED", "CANCELLED"]),
  PAID: new Set(["PENDING_CHAIN"]),
  PENDING_CHAIN: new Set(["SETTLED", "COMPENSATING"]),
  COMPENSATING: new Set(["REFUND_PENDING"]),
  REFUND_PENDING: new Set(["REFUNDED"]),
  SETTLED: new Set(),
  REFUNDED: new Set(),
  EXPIRED: new Set(),
  CANCELLED: new Set(),
});

function conflict(message, code = "INVALID_RESALE_TRANSITION") {
  const error = new Error(message);
  error.statusCode = 409;
  error.code = code;
  return error;
}

function assertResaleTransition(fromStatus, toStatus) {
  const allowed = RESALE_TRANSITIONS[fromStatus];
  if (!allowed || !allowed.has(toStatus)) {
    throw conflict(`Invalid resale transition from ${fromStatus} to ${toStatus}`);
  }
  return true;
}

function positiveAmount(value, label) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`${label} must be a positive amount`);
  return Math.round(amount);
}

function validPercent(value, label) {
  const percent = Number(value);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error(`${label} must be between 0 and 100`);
  return percent;
}

function buildResaleSnapshot({
  listingPrice,
  originalPrice,
  maxPriceMultiplier,
  platformFeePercent,
  organizerRoyaltyPercent,
  currency = "VND",
}) {
  const grossAmount = positiveAmount(listingPrice, "listingPrice");
  const original = positiveAmount(originalPrice, "originalPrice");
  const multiplier = Number(maxPriceMultiplier);
  if (!Number.isFinite(multiplier) || multiplier < 1) throw new Error("maxPriceMultiplier must be at least 1");
  const maxAllowedPrice = original * multiplier;
  if (Number(listingPrice) > maxAllowedPrice) throw conflict("Listing price exceeds the resale price cap", "RESALE_PRICE_CAP_EXCEEDED");

  const feePercent = validPercent(platformFeePercent, "platformFeePercent");
  const royaltyPercent = validPercent(organizerRoyaltyPercent, "organizerRoyaltyPercent");
  if (feePercent + royaltyPercent >= 100) throw new Error("Combined resale fees must be below 100 percent");

  const platformFeeAmount = Math.round(grossAmount * feePercent / 100);
  const organizerRoyaltyAmount = Math.round(grossAmount * royaltyPercent / 100);
  const sellerNetAmount = grossAmount - platformFeeAmount - organizerRoyaltyAmount;
  if (sellerNetAmount <= 0) throw new Error("Combined resale fees leave no seller proceeds");

  return {
    grossAmount,
    platformFeeAmount,
    organizerRoyaltyAmount,
    sellerNetAmount,
    originalPrice: original,
    maxAllowedPrice,
    maxPriceMultiplier: multiplier,
    platformFeePercent: feePercent,
    organizerRoyaltyPercent: royaltyPercent,
    currency,
  };
}

function buildResaleEscrowEntries({ amount }) {
  const gross = positiveAmount(amount, "amount");
  return [
    { accountCode: "PAYOS_CLEARING", direction: "DEBIT", amount: gross },
    { accountCode: "RESALE_ESCROW_LIABILITY", direction: "CREDIT", amount: gross },
  ];
}

function buildResaleSettlementEntries({ grossAmount, platformFeeAmount, organizerRoyaltyAmount, sellerNetAmount }) {
  const gross = positiveAmount(grossAmount, "grossAmount");
  const fee = Math.round(Number(platformFeeAmount));
  const royalty = Math.round(Number(organizerRoyaltyAmount));
  const seller = positiveAmount(sellerNetAmount, "sellerNetAmount");
  if (![fee, royalty].every((amount) => Number.isFinite(amount) && amount >= 0)) throw new Error("Settlement fees must be non-negative");
  if (fee + royalty + seller !== gross) throw new Error("Resale settlement does not equal gross amount");
  return [
    { accountCode: "RESALE_ESCROW_LIABILITY", direction: "DEBIT", amount: gross },
    { accountCode: "PLATFORM_FEE_REVENUE", direction: "CREDIT", amount: fee },
    { accountCode: "ORGANIZER_ROYALTY_PAYABLE", direction: "CREDIT", amount: royalty },
    { accountCode: "SELLER_PAYABLE", direction: "CREDIT", amount: seller },
  ].filter((entry) => entry.amount > 0);
}

function buildResaleRefundEntries({ amount }) {
  const refund = positiveAmount(amount, "amount");
  return [
    { accountCode: "RESALE_ESCROW_LIABILITY", direction: "DEBIT", amount: refund },
    { accountCode: "PAYOS_CLEARING", direction: "CREDIT", amount: refund },
  ];
}

function buildSellerPayoutEntries({ amount }) {
  const payout = positiveAmount(amount, "amount");
  return [
    { accountCode: "SELLER_PAYABLE", direction: "DEBIT", amount: payout },
    { accountCode: "PAYOUT_CLEARING", direction: "CREDIT", amount: payout },
  ];
}

function validateResalePayment(order, payment) {
  if (!order || order.status !== "PAYMENT_PENDING") throw conflict("Resale order status is not payable", "RESALE_NOT_PAYABLE");
  if (Number(order.payment_window_open) !== 1) throw conflict("Resale payment window has expired", "RESALE_PAYMENT_EXPIRED");
  if (String(order.provider_order_code) !== String(payment?.providerOrderCode)) {
    throw conflict("Resale payment provider order code mismatch", "RESALE_PAYMENT_MISMATCH");
  }
  if (!payment?.transactionId) throw conflict("Resale payment transaction ID is required", "RESALE_PAYMENT_MISMATCH");
  if (payment.status !== "PAID") throw conflict("Resale payment status is not successful", "RESALE_PAYMENT_MISMATCH");
  if (String(payment.currency).toUpperCase() !== String(order.currency).toUpperCase()) {
    throw conflict("Resale payment currency mismatch", "RESALE_PAYMENT_MISMATCH");
  }
  if (Math.round(Number(payment.amount)) !== Math.round(Number(order.gross_amount))) {
    throw conflict("Resale payment amount mismatch", "RESALE_PAYMENT_MISMATCH");
  }
  return true;
}

function assertSellerPayoutEligible(order, amount) {
  if (!order || order.status !== "SETTLED") throw conflict("Resale order must be settled before seller payout", "RESALE_NOT_SETTLED");
  if (order.payout_status !== "ELIGIBLE") throw conflict("Seller payout is not eligible", "RESALE_PAYOUT_NOT_ELIGIBLE");
  if (Math.round(Number(amount)) !== Math.round(Number(order.seller_net_amount))) {
    throw conflict("Seller payout amount must equal the snapshotted seller amount", "RESALE_PAYOUT_AMOUNT_MISMATCH");
  }
  return true;
}

module.exports = {
  RESALE_TRANSITIONS,
  assertResaleTransition,
  buildResaleSnapshot,
  buildResaleEscrowEntries,
  buildResaleSettlementEntries,
  buildResaleRefundEntries,
  buildSellerPayoutEntries,
  validateResalePayment,
  assertSellerPayoutEligible,
};
