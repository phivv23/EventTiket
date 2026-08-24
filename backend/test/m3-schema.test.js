const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("M3 migration persists logical operations, attempts, nonce leases and circuit state", () => {
  const migration = fs.readFileSync(
    path.join(__dirname, "..", "..", "database", "migrations", "009_m3_blockchain_delivery.sql"),
    "utf8"
  );
  for (const table of ["blockchain_transaction_attempts", "relayer_nonces", "blockchain_circuit_breakers"]) {
    assert.match(migration, new RegExp("CREATE TABLE IF NOT EXISTS `" + table + "`"));
  }
  for (const column of ["event_key", "contract_address", "relayer_address", "nonce", "receipt_block_hash", "confirmation_count", "release_id", "result_payload", "max_fee_per_gas", "max_priority_fee_per_gas"]) {
    assert.match(migration, new RegExp("`" + column + "`"));
  }
  assert.match(migration, /uq_blockchain_event_key/);
  assert.match(migration, /uq_blockchain_attempt_hash/);
  assert.match(migration, /outbox_events[\s\S]*processed_at/);
});

test("repository snapshots current fee fields for deterministic replacement", async () => {
  const { ChainTransactionRepository } = require("../src/services/chainTransactionRepository");
  const calls = [];
  const connection = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("MAX(attempt_no)")) return [[{ next_attempt: 1 }], []];
      return [{ affectedRows: 1 }, []];
    },
  };
  const repository = new ChainTransactionRepository({ pool: { async getConnection() { return connection; } } });
  await repository.markSubmitted("op-1", {
    txHash: `0x${"1".repeat(64)}`, nonce: 7,
    fees: { maxFeePerGas: 113n, maxPriorityFeePerGas: 23n },
  });
  const update = calls.find((call) => call.sql.includes("UPDATE blockchain_transactions SET status = 'SUBMITTED'"));
  assert.match(update.sql, /max_fee_per_gas/);
  assert.match(update.sql, /max_priority_fee_per_gas/);
  assert.equal(update.params.includes("113"), true);
  assert.equal(update.params.includes("23"), true);
});
