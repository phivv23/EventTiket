const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");

test("M5 migration creates resale escrow, webhook, refund and seller payout records", () => {
  const migration = fs.readFileSync(path.join(root, "database/migrations/011_m5_marketplace_settlement.sql"), "utf8");
  for (const table of [
    "resale_orders",
    "resale_payment_attempts",
    "resale_payments",
    "resale_webhook_receipts",
    "resale_refunds",
    "resale_payouts",
  ]) assert.match(migration, new RegExp("CREATE TABLE IF NOT EXISTS `" + table + "`"));
  for (const invariant of [
    "uq_resale_order_idempotency",
    "uq_resale_provider_transaction",
    "uq_resale_webhook_idempotency",
    "uq_resale_refund_provider_reference",
    "uq_resale_payout_provider_reference",
    "reserved_order_id",
    "chain_listing_id",
    "pending_action",
    "status_version",
    "seller_net_amount",
    "organizer_royalty_amount",
    "RESALE_ESCROW",
    "RESALE_SETTLEMENT",
    "SELLER_PAYOUT",
    "RESALE_CHAIN_TIMEOUT",
  ]) assert.match(migration, new RegExp(invariant));

  for (const preserved of [
    "PAYMENT_MISMATCH", "CHAIN_TX_DROPPED", "CHECKIN_CONFLICT",
  ]) assert.match(migration, new RegExp(preserved), `must preserve ${preserved}`);
});

test("M5 marketplace API exposes authenticated resale order, PayOS and admin compensation operations", () => {
  const routes = fs.readFileSync(path.join(root, "backend/src/routes/marketplace.routes.js"), "utf8");
  const app = fs.readFileSync(path.join(root, "backend/src/app.js"), "utf8");
  for (const endpoint of [
    "resale-operations",
    "resale-orders/:id",
    "resale-orders/:id/payos",
    "resale-orders/:id/refunds",
    "resale-orders/:id/payouts",
  ]) assert.match(routes, new RegExp(endpoint.replaceAll("/", "\\/")));
  assert.match(routes, /requireRole/);
  assert.match(app, /marketplace/);
});
