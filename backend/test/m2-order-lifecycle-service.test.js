const test = require("node:test");
const assert = require("node:assert/strict");

const { OrderLifecycleService } = require("../src/services/orderLifecycle.service");

test("order transition uses optimistic versioning and appends immutable history", async () => {
  const calls = [];
  const connection = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("UPDATE orders")) return [{ affectedRows: 1 }, []];
      return [{ affectedRows: 1 }, []];
    },
  };
  const order = { id: "order-1", status: "PENDING_PAYMENT", status_version: 3 };
  const result = await new OrderLifecycleService().transition(connection, order, "PAID", {
    actorUserId: "user-1",
    reason: "PAYOS_VERIFIED",
  });
  assert.equal(result.status, "PAID");
  assert.equal(result.status_version, 4);
  const update = calls.find((call) => call.sql.includes("UPDATE orders"));
  assert.deepEqual(update.params.slice(-3), ["order-1", "PENDING_PAYMENT", 3]);
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO order_status_history")).length, 1);
});

test("concurrent order transition returns 409 instead of overwriting state", async () => {
  const connection = { async query(sql) {
    if (sql.includes("UPDATE orders")) return [{ affectedRows: 0 }, []];
    return [{ affectedRows: 1 }, []];
  } };
  await assert.rejects(
    () => new OrderLifecycleService().transition(
      connection,
      { id: "order-1", status: "PENDING_PAYMENT", status_version: 1 },
      "PAID"
    ),
    (error) => error.statusCode === 409 && error.code === "ORDER_CONCURRENT_MODIFICATION"
  );
});
