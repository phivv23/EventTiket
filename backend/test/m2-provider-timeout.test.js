const test = require("node:test");
const assert = require("node:assert/strict");

test("PayOS link creation rejects non-payable orders and persists provider timeout details", async () => {
  const { PayOSService } = require("../src/services/payos.service");
  const calls = [];
  let orderStatus = "FULFILLED";
  const pool = { async query(sql, params = []) {
    calls.push({ sql, params });
    if (sql.includes("FROM orders o")) return [[{
      id: "order-1", order_code: "VTK-123456", status: orderStatus,
      final_amount: "100000", event_id: "event-1", event_name: "Event",
      organizer_id: "organizer-1", user_email: "user@example.com", user_name: "User",
      expires_at: "2026-12-01 00:00:00",
    }], []];
    if (sql.includes("FROM order_items")) return [[], []];
    return [{ affectedRows: 1 }, []];
  } };
  const service = new PayOSService({ pool });
  service.getPayOSClient = async () => ({
    isLive: true,
    client: { paymentRequests: { async create() { throw new Error("PayOS API timeout after 3.5s"); } } },
  });

  await assert.rejects(() => service.createPaymentLink("order-1", "user-1"), /not payable/i);
  orderStatus = "PENDING_PAYMENT";
  await service.createPaymentLink("order-1", "user-1");
  const failure = calls.find((call) => call.sql.includes("UPDATE payment_attempts SET status = 'FAILED'"));
  assert.ok(failure);
  assert.match(failure.sql, /last_error/);
  assert.match(String(failure.params[0]), /timeout/i);
});
