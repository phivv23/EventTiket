const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("M5 exposes marketplace abuse limits and Prometheus gauges", () => {
  const app = fs.readFileSync(path.resolve(__dirname, "../src/app.js"), "utf8");
  assert.match(app, /marketplace\/listings\/:id\/buy/);
  assert.match(app, /marketplace\/resale-orders\/:id\/payos/);
  for (const metric of [
    "vietticket_resale_escrow_pending",
    "vietticket_resale_refunds_pending",
    "vietticket_resale_payouts_pending",
  ]) assert.match(app, new RegExp(metric));
});
