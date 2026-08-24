const test = require("node:test");
const assert = require("node:assert/strict");

const { LedgerService } = require("../src/services/ledger.service");

test("posting a charge journal writes one immutable transaction and balanced entries", async () => {
  const calls = [];
  const connection = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("INSERT IGNORE INTO ledger_transactions")) return [{ affectedRows: 1 }, []];
      if (sql.includes("SELECT id FROM ledger_transactions")) return [[{ id: "ledger-tx-1" }], []];
      return [{ affectedRows: 1 }, []];
    },
  };
  const service = new LedgerService();
  const result = await service.postCharge(connection, {
    orderId: "order-1",
    paymentId: "payment-1",
    amount: 100000,
    platformFeeRate: 0.05,
  });

  assert.equal(result.idempotent, false);
  assert.equal(result.ledgerTransactionId, "ledger-tx-1");
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO ledger_entries")).length, 3);
  assert.ok(calls.every((call) => !JSON.stringify(call.params).includes("undefined")));
});

test("posting the same journal twice returns the existing transaction without duplicate entries", async () => {
  const calls = [];
  const connection = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("INSERT IGNORE INTO ledger_transactions")) return [{ affectedRows: 0 }, []];
      if (sql.includes("SELECT id FROM ledger_transactions")) return [[{ id: "ledger-existing" }], []];
      return [{ affectedRows: 1 }, []];
    },
  };
  const result = await new LedgerService().postCharge(connection, {
    orderId: "order-1",
    paymentId: "payment-1",
    amount: 100000,
    platformFeeRate: 0.05,
  });
  assert.deepEqual(result, { ledgerTransactionId: "ledger-existing", idempotent: true });
  assert.equal(calls.some((call) => call.sql.includes("INSERT INTO ledger_entries")), false);
});
