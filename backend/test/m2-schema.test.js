const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("M2 migration defines lifecycle, immutable ledger, refunds, payouts and operational issues", () => {
  const migration = fs.readFileSync(
    path.join(__dirname, "..", "..", "database", "migrations", "008_m2_payment_ledger.sql"),
    "utf8"
  );
  for (const table of ["ledger_transactions", "ledger_entries", "refunds", "payouts", "operational_issues"]) {
    assert.match(migration, new RegExp("CREATE TABLE IF NOT EXISTS `" + table + "`"));
  }
  assert.match(migration, /PENDING_PAYMENT/);
  assert.match(migration, /FULFILLING/);
  assert.match(migration, /inventory_released_at/);
  assert.match(migration, /uq_refunds_provider_reference/);
  assert.match(migration, /uq_payout_provider_reference/);
  assert.match(migration, /SIGNAL SQLSTATE '45000'/);
});

test("migration verifier requires all M2 commercial tables", () => {
  const { REQUIRED_M2_TABLES } = require("../../database/scripts/verifyMigration");
  assert.deepEqual(REQUIRED_M2_TABLES, [
    "order_status_history",
    "ledger_transactions",
    "ledger_entries",
    "refunds",
    "payouts",
    "operational_issues",
  ]);
});
