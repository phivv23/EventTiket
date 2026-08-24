const test = require("node:test");
const assert = require("node:assert/strict");

const {
  assertOrderTransition,
  isTerminalOrderStatus,
} = require("../src/domain/orderLifecycle");
const {
  assertBalanced,
  buildChargeEntries,
  buildRefundEntries,
  buildPayoutEntries,
} = require("../src/domain/ledger");

test("order lifecycle accepts the commercial happy path", () => {
  assert.doesNotThrow(() => assertOrderTransition("PENDING_PAYMENT", "PAID"));
  assert.doesNotThrow(() => assertOrderTransition("PAID", "FULFILLING"));
  assert.doesNotThrow(() => assertOrderTransition("FULFILLING", "FULFILLED"));
  assert.equal(isTerminalOrderStatus("FULFILLED"), true);
});

test("order lifecycle rejects skipped and post-terminal transitions with HTTP 409", () => {
  assert.throws(
    () => assertOrderTransition("PENDING_PAYMENT", "FULFILLED"),
    (error) => error.statusCode === 409 && error.code === "INVALID_ORDER_TRANSITION"
  );
  assert.throws(
    () => assertOrderTransition("REFUNDED", "FULFILLING"),
    (error) => error.statusCode === 409 && error.code === "INVALID_ORDER_TRANSITION"
  );
});

test("charge journal splits clearing, fee and organizer payable and remains balanced", () => {
  const entries = buildChargeEntries({ amount: 100000, platformFeeRate: 0.05 });
  assert.deepEqual(entries, [
    { accountCode: "PAYOS_CLEARING", direction: "DEBIT", amount: 100000 },
    { accountCode: "PLATFORM_FEE_REVENUE", direction: "CREDIT", amount: 5000 },
    { accountCode: "ORGANIZER_PAYABLE", direction: "CREDIT", amount: 95000 },
  ]);
  assert.doesNotThrow(() => assertBalanced(entries));
});

test("full and partial refunds reverse the original charge proportionally", () => {
  const full = buildRefundEntries({ refundAmount: 100000, originalAmount: 100000, originalFee: 5000 });
  assert.deepEqual(full, [
    { accountCode: "ORGANIZER_PAYABLE", direction: "DEBIT", amount: 95000 },
    { accountCode: "PLATFORM_FEE_REVENUE", direction: "DEBIT", amount: 5000 },
    { accountCode: "PAYOS_CLEARING", direction: "CREDIT", amount: 100000 },
  ]);
  assert.doesNotThrow(() => assertBalanced(full));

  const partial = buildRefundEntries({ refundAmount: 40000, originalAmount: 100000, originalFee: 5000 });
  assert.deepEqual(partial, [
    { accountCode: "ORGANIZER_PAYABLE", direction: "DEBIT", amount: 38000 },
    { accountCode: "PLATFORM_FEE_REVENUE", direction: "DEBIT", amount: 2000 },
    { accountCode: "PAYOS_CLEARING", direction: "CREDIT", amount: 40000 },
  ]);
  assert.doesNotThrow(() => assertBalanced(partial));
});

test("payout journal is balanced and invalid journals are rejected", () => {
  assert.doesNotThrow(() => assertBalanced(buildPayoutEntries({ amount: 95000 })));
  assert.throws(
    () => assertBalanced([
      { accountCode: "PAYOS_CLEARING", direction: "DEBIT", amount: 100 },
      { accountCode: "ORGANIZER_PAYABLE", direction: "CREDIT", amount: 99 },
    ]),
    /not balanced/i
  );
  assert.throws(() => buildPayoutEntries({ amount: 0 }), /positive/i);
});
