const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DETECTORS } = require("../src/services/reconciliation.service");

test("M5 reconciliation detects resale payment, chain, refund and payout problems", () => {
  const m5 = new Map(DETECTORS.filter((item) => item.issueType.startsWith("RESALE_")).map((item) => [item.issueType, item]));
  for (const issueType of [
    "RESALE_PAYMENT_MISMATCH", "RESALE_CHAIN_TIMEOUT", "RESALE_REFUND_PENDING", "RESALE_PAYOUT_PENDING",
  ]) assert.ok(m5.has(issueType), `missing ${issueType}`);
  assert.match(m5.get("RESALE_PAYMENT_MISMATCH").sql, /resale_payments/);
  assert.match(m5.get("RESALE_CHAIN_TIMEOUT").sql, /PENDING_CHAIN/);
  assert.match(m5.get("RESALE_PAYOUT_PENDING").sql, /payout_status/);
});

test("reconciliation process expires unpaid resale reservations before mismatch scans", () => {
  const source = fs.readFileSync(path.resolve(__dirname, "../src/reconcile.js"), "utf8");
  assert.match(source, /expireReservations/);
  assert.match(source, /resaleSettlementService/);
});
