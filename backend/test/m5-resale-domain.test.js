const test = require("node:test");
const assert = require("node:assert/strict");

const {
  assertResaleTransition,
  buildResaleSnapshot,
  buildResaleEscrowEntries,
  buildResaleSettlementEntries,
  buildResaleRefundEntries,
  buildSellerPayoutEntries,
  validateResalePayment,
  assertSellerPayoutEligible,
} = require("../src/domain/resale");
const { assertBalanced } = require("../src/domain/ledger");

test("resale state machine permits payment, chain settlement and compensation only in order", () => {
  assert.doesNotThrow(() => assertResaleTransition("PAYMENT_PENDING", "PAID"));
  assert.doesNotThrow(() => assertResaleTransition("PAID", "PENDING_CHAIN"));
  assert.doesNotThrow(() => assertResaleTransition("PENDING_CHAIN", "SETTLED"));
  assert.doesNotThrow(() => assertResaleTransition("PENDING_CHAIN", "COMPENSATING"));
  assert.doesNotThrow(() => assertResaleTransition("COMPENSATING", "REFUND_PENDING"));
  assert.doesNotThrow(() => assertResaleTransition("REFUND_PENDING", "REFUNDED"));
  assert.throws(
    () => assertResaleTransition("PAYMENT_PENDING", "SETTLED"),
    (error) => error.statusCode === 409 && error.code === "INVALID_RESALE_TRANSITION"
  );
  assert.throws(() => assertResaleTransition("REFUNDED", "PENDING_CHAIN"), /transition/i);
});

test("resale payment must match provider code, amount, currency and payable state", () => {
  const order = {
    status: "PAYMENT_PENDING",
    gross_amount: "110001.00",
    currency: "VND",
    provider_order_code: "85000123",
    payment_window_open: 1,
  };
  const payment = {
    providerOrderCode: "85000123",
    transactionId: "payos-resale-1",
    amount: 110001,
    currency: "VND",
    status: "PAID",
  };
  assert.doesNotThrow(() => validateResalePayment(order, payment));
  assert.throws(() => validateResalePayment(order, { ...payment, amount: 110000 }), /amount/i);
  assert.throws(() => validateResalePayment(order, { ...payment, providerOrderCode: "other" }), /order code/i);
  assert.throws(() => validateResalePayment({ ...order, status: "EXPIRED" }, payment), /status/i);
  assert.throws(() => validateResalePayment({ ...order, payment_window_open: 0 }, payment), /expired/i);
});

test("seller payout is blocked until chain settlement and exact payable amount", () => {
  assert.doesNotThrow(() => assertSellerPayoutEligible({
    status: "SETTLED",
    payout_status: "ELIGIBLE",
    seller_net_amount: "101751.00",
  }, 101751));
  assert.throws(() => assertSellerPayoutEligible({
    status: "PENDING_CHAIN", payout_status: "BLOCKED", seller_net_amount: 101751,
  }, 101751), /settled/i);
  assert.throws(() => assertSellerPayoutEligible({
    status: "SETTLED", payout_status: "ELIGIBLE", seller_net_amount: 101751,
  }, 100000), /amount/i);
});

test("resale snapshot uses integer minor units and preserves cap, fees, royalty and seller net", () => {
  assert.deepEqual(buildResaleSnapshot({
    listingPrice: 110001,
    originalPrice: 100001,
    maxPriceMultiplier: 1.1,
    platformFeePercent: 5,
    organizerRoyaltyPercent: 2.5,
  }), {
    grossAmount: 110001,
    platformFeeAmount: 5500,
    organizerRoyaltyAmount: 2750,
    sellerNetAmount: 101751,
    originalPrice: 100001,
    maxAllowedPrice: 110001.1,
    maxPriceMultiplier: 1.1,
    platformFeePercent: 5,
    organizerRoyaltyPercent: 2.5,
    currency: "VND",
  });
  assert.throws(() => buildResaleSnapshot({
    listingPrice: 110002,
    originalPrice: 100001,
    maxPriceMultiplier: 1.1,
    platformFeePercent: 5,
    organizerRoyaltyPercent: 2.5,
  }), /price cap/i);
  assert.throws(() => buildResaleSnapshot({
    listingPrice: 100000,
    originalPrice: 100000,
    maxPriceMultiplier: 1.1,
    platformFeePercent: 75,
    organizerRoyaltyPercent: 30,
  }), /fees/i);
});

test("resale escrow, settlement, refund and seller payout journals are independently balanced", () => {
  const escrow = buildResaleEscrowEntries({ amount: 110001 });
  assert.deepEqual(escrow, [
    { accountCode: "PAYOS_CLEARING", direction: "DEBIT", amount: 110001 },
    { accountCode: "RESALE_ESCROW_LIABILITY", direction: "CREDIT", amount: 110001 },
  ]);

  const settlement = buildResaleSettlementEntries({
    grossAmount: 110001,
    platformFeeAmount: 5500,
    organizerRoyaltyAmount: 2750,
    sellerNetAmount: 101751,
  });
  assert.deepEqual(settlement, [
    { accountCode: "RESALE_ESCROW_LIABILITY", direction: "DEBIT", amount: 110001 },
    { accountCode: "PLATFORM_FEE_REVENUE", direction: "CREDIT", amount: 5500 },
    { accountCode: "ORGANIZER_ROYALTY_PAYABLE", direction: "CREDIT", amount: 2750 },
    { accountCode: "SELLER_PAYABLE", direction: "CREDIT", amount: 101751 },
  ]);

  const refund = buildResaleRefundEntries({ amount: 110001 });
  const payout = buildSellerPayoutEntries({ amount: 101751 });
  for (const entries of [escrow, settlement, refund, payout]) {
    assert.doesNotThrow(() => assertBalanced(entries));
  }
  assert.deepEqual(refund, [
    { accountCode: "RESALE_ESCROW_LIABILITY", direction: "DEBIT", amount: 110001 },
    { accountCode: "PAYOS_CLEARING", direction: "CREDIT", amount: 110001 },
  ]);
  assert.deepEqual(payout, [
    { accountCode: "SELLER_PAYABLE", direction: "DEBIT", amount: 101751 },
    { accountCode: "PAYOUT_CLEARING", direction: "CREDIT", amount: 101751 },
  ]);
});
