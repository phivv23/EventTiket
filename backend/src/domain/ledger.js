function normalizeMoney(value, label = "amount") {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`${label} must be a positive amount`);
  return Math.round(amount * 100) / 100;
}

function toMinorUnits(value) {
  return Math.round(Number(value) * 100);
}

function assertBalanced(entries) {
  if (!Array.isArray(entries) || entries.length < 2) throw new Error("Ledger journal requires at least two entries");
  let debit = 0;
  let credit = 0;
  for (const entry of entries) {
    const amount = normalizeMoney(entry.amount, "ledger entry amount");
    if (entry.direction === "DEBIT") debit += toMinorUnits(amount);
    else if (entry.direction === "CREDIT") credit += toMinorUnits(amount);
    else throw new Error(`Invalid ledger direction: ${entry.direction}`);
  }
  if (debit !== credit) throw new Error(`Ledger journal is not balanced: debit=${debit}, credit=${credit}`);
  return true;
}

function buildChargeEntries({ amount, platformFeeRate }) {
  const gross = normalizeMoney(amount);
  const rate = Number(platformFeeRate);
  if (!Number.isFinite(rate) || rate < 0 || rate >= 1) throw new Error("platformFeeRate must be between 0 and 1");
  const fee = Math.round(gross * rate * 100) / 100;
  const organizer = Math.round((gross - fee) * 100) / 100;
  const entries = [
    { accountCode: "PAYOS_CLEARING", direction: "DEBIT", amount: gross },
    { accountCode: "PLATFORM_FEE_REVENUE", direction: "CREDIT", amount: fee },
    { accountCode: "ORGANIZER_PAYABLE", direction: "CREDIT", amount: organizer },
  ].filter((entry) => entry.amount > 0);
  assertBalanced(entries);
  return entries;
}

function buildRefundEntries({ refundAmount, originalAmount, originalFee }) {
  const refund = normalizeMoney(refundAmount, "refundAmount");
  const original = normalizeMoney(originalAmount, "originalAmount");
  const fee = Number(originalFee);
  if (!Number.isFinite(fee) || fee < 0 || refund > original) throw new Error("Refund exceeds the original charge or has an invalid fee");
  const reversedFee = Math.min(fee, Math.round((fee * refund / original) * 100) / 100);
  const organizer = Math.round((refund - reversedFee) * 100) / 100;
  const entries = [
    { accountCode: "ORGANIZER_PAYABLE", direction: "DEBIT", amount: organizer },
    { accountCode: "PLATFORM_FEE_REVENUE", direction: "DEBIT", amount: reversedFee },
    { accountCode: "PAYOS_CLEARING", direction: "CREDIT", amount: refund },
  ].filter((entry) => entry.amount > 0);
  assertBalanced(entries);
  return entries;
}

function buildPayoutEntries({ amount }) {
  const payout = normalizeMoney(amount);
  const entries = [
    { accountCode: "ORGANIZER_PAYABLE", direction: "DEBIT", amount: payout },
    { accountCode: "PAYOUT_CLEARING", direction: "CREDIT", amount: payout },
  ];
  assertBalanced(entries);
  return entries;
}

module.exports = { assertBalanced, buildChargeEntries, buildRefundEntries, buildPayoutEntries };
