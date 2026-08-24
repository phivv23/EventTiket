const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { RefundService } = require("../src/services/refund.service");

function refundConnection({ refundStatus = "REQUESTED" } = {}) {
  const calls = [];
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM orders o") && sql.includes("JOIN payments")) return [[{
        id: "order-1", user_id: "user-1", status: "FULFILLED", status_version: 3,
        final_amount: "100000", payment_id: "payment-1", payment_amount: "100000", currency: "VND",
      }], []];
      if (sql.includes("SUM(CASE WHEN le.account_code")) return [[{ original_fee: "5000" }], []];
      if (sql.includes("SELECT r.*") && sql.includes("FROM refunds")) return [[{
        id: "refund-1", order_id: "order-1", payment_id: "payment-1", amount: "100000",
        currency: "VND", status: refundStatus, original_amount: "100000", original_fee: "5000",
        order_status: "REFUND_PENDING", status_version: 4,
      }], []];
      if (sql.includes("SELECT id, status, amount") && sql.includes("FROM refunds")) return [[{
        id: "refund-1", status: "REQUESTED", amount: "100000",
      }], []];
      return [{ affectedRows: 1 }, []];
    },
    async commit() {}, async rollback() {}, release() {},
  };
  return { connection, calls };
}

test("refund request is idempotent, transitions order and quarantines every right", async () => {
  const { connection, calls } = refundConnection();
  const transitions = [];
  const service = new RefundService({
    pool: { async getConnection() { return connection; } },
    lifecycleService: { async transition(_connection, order, status) {
      transitions.push([order.status, status]);
      return { ...order, status, status_version: order.status_version + 1 };
    } },
    ledgerService: {},
  });
  const result = await service.requestRefund({
    orderId: "order-1", amount: 100000, reason: "Event cancelled",
    requestedBy: "user-1", requesterRole: "CUSTOMER", idempotencyKey: "refund-request-1",
  });
  assert.equal(result.status, "REQUESTED");
  assert.deepEqual(transitions, [["FULFILLED", "REFUND_PENDING"]]);
  assert.equal(calls.filter((call) => call.sql.includes("quarantined_at = NOW()" )).length, 3);
  assert.equal(calls.filter((call) => call.sql.includes("INSERT IGNORE INTO refunds")).length, 1);
});

test("completed refund requires provider proof, posts reversing ledger and revokes rights", async () => {
  const { connection, calls } = refundConnection();
  const ledgerCalls = [];
  const transitions = [];
  const service = new RefundService({
    pool: { async getConnection() { return connection; } },
    lifecycleService: { async transition(_connection, order, status) {
      transitions.push(status);
      return { ...order, status, status_version: order.status_version + 1 };
    } },
    ledgerService: { async postRefund(_connection, data) { ledgerCalls.push(data); } },
  });
  await assert.rejects(
    () => service.completeRefund({ refundId: "refund-1", approverId: "admin-1", providerReference: "" }),
    /provider reference/i
  );
  const result = await service.completeRefund({
    refundId: "refund-1", approverId: "admin-1", providerReference: "payos-refund-123",
  });
  assert.equal(result.status, "COMPLETED");
  assert.equal(ledgerCalls.length, 1);
  assert.equal(ledgerCalls[0].originalFee, 5000);
  assert.deepEqual(transitions, ["REFUNDED"]);
  assert.equal(calls.filter((call) => call.sql.includes("SET status = 'REVOKED'")).length, 1);
  assert.equal(calls.some((call) => JSON.stringify(call.params).includes("payos-refund-123")), true);
});

test("refund HTTP interface requires authentication, validation and admin completion", () => {
  const routes = fs.readFileSync(path.join(__dirname, "..", "src", "routes", "payment.routes.js"), "utf8");
  assert.match(routes, /orders\/:orderId\/refunds.*authenticate.*refundRequestSchema.*requestRefund/s);
  assert.match(routes, /refunds\/:refundId\/complete.*authenticate.*authorize\("ADMIN"\).*completeRefundSchema.*completeRefund/s);
});

test("quarantined rights cannot be converted, assigned, transferred or scanned", () => {
  const tickets = fs.readFileSync(path.join(__dirname, "..", "src", "services", "ticket.service.js"), "utf8");
  assert.match(tickets, /rtb\.quarantined_at/);
  assert.ok((tickets.match(/rtt\.quarantined_at/g) || []).length >= 2);
  assert.match(tickets, /ticket\.quarantined_at/);
});
