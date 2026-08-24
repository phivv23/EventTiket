const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { FulfillmentService } = require("../src/services/fulfillment.service");

test("order becomes FULFILLED only after every RTB is confirmed on chain", async () => {
  const calls = [];
  const transitions = [];
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("JOIN rtbs") && sql.includes("FOR UPDATE")) return [[{
        id: "order-1", status: "FULFILLING", status_version: 2,
      }], []];
      if (sql.includes("COUNT(*) AS pending_count")) return [[{ pending_count: 0 }], []];
      return [{ affectedRows: 1 }, []];
    },
    async commit() {}, async rollback() {}, release() {},
  };
  const service = new FulfillmentService({
    pool: { async getConnection() { return connection; } },
    lifecycleService: { async transition(_connection, order, status) {
      transitions.push(status);
      return { ...order, status, status_version: order.status_version + 1 };
    } },
  });
  const result = await service.finalizeOrderForRTB("rtb-1");
  assert.equal(result.status, "FULFILLED");
  assert.deepEqual(transitions, ["FULFILLED"]);
  assert.equal(calls.filter((call) => call.sql.includes("UPDATE seats SET status = 'SOLD'")).length, 1);
});

test("order remains FULFILLING while any RTB is not minted", async () => {
  const connection = {
    async beginTransaction() {},
    async query(sql) {
      if (sql.includes("JOIN rtbs") && sql.includes("FOR UPDATE")) return [[{
        id: "order-1", status: "FULFILLING", status_version: 2,
      }], []];
      if (sql.includes("COUNT(*) AS pending_count")) return [[{ pending_count: 1 }], []];
      return [{ affectedRows: 1 }, []];
    },
    async commit() {}, async rollback() {}, release() {},
  };
  const result = await new FulfillmentService({
    pool: { async getConnection() { return connection; } },
    lifecycleService: { async transition() { throw new Error("must not transition"); } },
  }).finalizeOrderForRTB("rtb-1");
  assert.equal(result.status, "FULFILLING");
});

test("blockchain worker finalizes the parent order after RTB confirmation", () => {
  const worker = fs.readFileSync(path.join(__dirname, "..", "src", "queue", "blockchain.queue.js"), "utf8");
  assert.match(worker, /finalizeOrderForRTB\(payload\.rtbId\)/);
});
