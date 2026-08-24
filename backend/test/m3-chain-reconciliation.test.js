const test = require("node:test");
const assert = require("node:assert/strict");
const { ChainReconciliationService } = require("../src/services/chainReconciliation.service");

test("chain reconciliation detects dropped and reorged transactions and opens the circuit", async () => {
  const calls = [];
  const pool = { async query(sql, params = []) {
    calls.push({ sql, params });
    if (sql.includes("FROM blockchain_transactions") && sql.includes("IN ('SUBMITTED','CONFIRMED')")) return [[
      { id: "pending", status: "SUBMITTED", tx_hash: "0x01", submitted_at: new Date(0), chain_id: 43113 },
      { id: "confirmed", status: "CONFIRMED", tx_hash: "0x02", receipt_block_number: 7, receipt_block_hash: "0xold", chain_id: 43113 },
    ], []];
    return [{ affectedRows: 1 }, []];
  } };
  const provider = {
    getTransactionReceipt: async (hash) => hash === "0x01" ? null : ({ blockNumber: 7, blockHash: "0xnew", status: 1 }),
    getBlockNumber: async () => 10,
    getBlock: async () => ({ hash: "0xnew" }),
  };
  const service = new ChainReconciliationService({ pool, provider, staleAfterMs: 1 });
  const summary = await service.run();
  assert.deepEqual(summary, { checked: 2, dropped: 1, reorged: 1, confirmationsUpdated: 0 });
  assert.ok(calls.some((call) => call.sql.includes("status = 'DROPPED'")));
  assert.ok(calls.some((call) => call.sql.includes("status = 'REORGED'")));
  assert.ok(calls.some((call) => call.sql.includes("blockchain_circuit_breakers")));
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO operational_issues")).length, 2);
});

test("chain reconciliation refreshes confirmation depth for canonical receipts", async () => {
  const calls = [];
  const pool = { async query(sql, params = []) {
    calls.push({ sql, params });
    if (sql.includes("IN ('SUBMITTED','CONFIRMED')")) return [[
      { id: "confirmed", status: "CONFIRMED", tx_hash: "0x02", receipt_block_number: 7, receipt_block_hash: "0xcanonical", chain_id: 43113 },
    ], []];
    return [{ affectedRows: 1 }, []];
  } };
  const provider = {
    getTransactionReceipt: async () => ({ blockNumber: 7, blockHash: "0xcanonical", status: 1 }),
    getBlockNumber: async () => 10,
    getBlock: async () => ({ hash: "0xcanonical" }),
  };
  const summary = await new ChainReconciliationService({ pool, provider }).run();
  assert.equal(summary.confirmationsUpdated, 1);
  assert.ok(calls.some((call) => call.params[0] === 4));
});
