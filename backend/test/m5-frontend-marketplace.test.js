const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("marketplace UI reserves idempotently, opens PayOS and polls explicit resale states", () => {
  const page = fs.readFileSync(path.resolve(__dirname, "../../frontend/src/pages/MarketplacePage.jsx"), "utf8");
  assert.match(page, /idempotency-key/);
  assert.match(page, /resale-orders\/\$\{[^}]+\}\/payos/);
  assert.match(page, /resale-orders\/\$\{[^}]+\}/);
  for (const state of ["PAYMENT_PENDING", "PENDING_CHAIN", "SETTLED", "REFUND_PENDING", "REFUNDED"]) {
    assert.match(page, new RegExp(state));
  }
  assert.match(page, /checkoutUrl/);
  assert.doesNotMatch(page, /chuyển giao tức thì/i);
});

test("admin operations UI exposes explicit M5 refund and payout controls", () => {
  const page = fs.readFileSync(path.resolve(__dirname, "../../frontend/src/pages/OrganizerDashboardPage.jsx"), "utf8");
  assert.match(page, /resale-operations/);
  assert.match(page, /RESALE_REFUND_PENDING/);
  assert.match(page, /RESALE_PAYOUT_PENDING/);
  assert.match(page, /resale-orders\/\$\{[^}]+\}\/refunds/);
  assert.match(page, /resale-orders\/\$\{[^}]+\}\/payouts/);
});
