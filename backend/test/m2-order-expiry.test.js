const test = require("node:test");
const assert = require("node:assert/strict");

const { OrderCleanupService } = require("../src/services/orderCleanup.service");

test("expired order releases inventory, seat and draft rights exactly once", async () => {
  const calls = [];
  let claimed = false;
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM orders") && sql.includes("FOR UPDATE")) {
        return claimed ? [[], []] : [[{ id: "order-1", order_code: "VTK-1", event_id: "event-1", status_version: 0 }], []];
      }
      if (sql.includes("UPDATE orders") && sql.includes("inventory_released_at")) {
        if (claimed) return [{ affectedRows: 0 }, []];
        claimed = true;
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes("FROM order_items")) return [[{
        category_id: "category-1", quantity: 2, seat_id: "seat-1",
      }], []];
      return [{ affectedRows: 1 }, []];
    },
    async commit() {}, async rollback() {}, release() {},
  };
  const redisDeletes = [];
  const service = new OrderCleanupService({
    pool: { async getConnection() { return connection; } },
    redis: { async del(key) { redisDeletes.push(key); } },
    logger: { info() {}, error() {} },
  });

  const first = await service.cleanupExpiredOrders();
  const second = await service.cleanupExpiredOrders();

  assert.equal(first.expired, 1);
  assert.equal(second.expired, 0);
  assert.equal(calls.filter((call) => call.sql.includes("available_inventory = available_inventory +")).length, 1);
  assert.equal(calls.filter((call) => call.sql.includes("UPDATE seats SET status = 'AVAILABLE'")).length, 1);
  assert.deepEqual(redisDeletes, ["seat:event-1:seat-1"]);
});

test("a lost expiry claim does not release inventory", async () => {
  const calls = [];
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM orders") && sql.includes("FOR UPDATE")) {
        return [[{ id: "order-1", order_code: "VTK-1", event_id: "event-1", status_version: 2 }], []];
      }
      if (sql.includes("UPDATE orders") && sql.includes("inventory_released_at")) return [{ affectedRows: 0 }, []];
      return [[], []];
    },
    async commit() {}, async rollback() {}, release() {},
  };
  const result = await new OrderCleanupService({
    pool: { async getConnection() { return connection; } },
    redis: { async del() {} }, logger: { info() {}, error() {} },
  }).cleanupExpiredOrders();
  assert.equal(result.expired, 0);
  assert.equal(calls.some((call) => call.sql.includes("available_inventory = available_inventory +")), false);
});
