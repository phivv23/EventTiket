const test = require("node:test");
const assert = require("node:assert/strict");

test("verified PayOS payment posts ledger and moves order to FULFILLING before delivery", async () => {
  const { PaymentService } = require("../src/services/payment.service");
  const calls = [];
  const transitions = [];
  const ledgerCalls = [];
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM orders o") && sql.includes("FOR UPDATE")) return [[{
        id: "order-1", order_code: "VTK-1", final_amount: "100000", status: "PENDING_PAYMENT",
        status_version: 0, user_email: "user@example.com", user_id: "user-1", event_name: "Event",
        event_id: "event-1", wallet_address: "0x0000000000000000000000000000000000000001",
      }], []];
      if (sql.includes("FROM webhook_receipts") && sql.includes("FOR UPDATE")) {
        return [[{ status: "PROCESSING", payload_hash: "payload-hash", response_payload: null }], []];
      }
      if (sql.includes("SELECT * FROM rtbs")) return [[{
        id: "rtb-1", category_id: "category-1", original_price: "100000", expires_at: "2026-12-01",
      }], []];
      return [{ affectedRows: 1 }, []];
    },
    async commit() {}, async rollback() {}, release() {},
  };
  const lifecycleService = {
    async transition(_connection, order, toStatus) {
      transitions.push([order.status, toStatus]);
      return { ...order, status: toStatus, status_version: Number(order.status_version || 0) + 1 };
    },
  };
  const ledgerService = {
    async postCharge(_connection, data) { ledgerCalls.push(data); return { ledgerTransactionId: "ledger-1" }; },
  };
  const service = new PaymentService({
    pool: { async getConnection() { return connection; } },
    emailService: { async sendOrderConfirmationEmail() {} },
    lifecycleService,
    ledgerService,
  });

  const result = await service.processPaymentWebhook({
    orderCode: "VTK-1", transactionId: "payos-transaction-1", amount: 100000,
    currency: "VND", status: "PAID", paymentMethod: "PAYOS",
    rawBodyHash: "payload-hash", providerOrderCode: "123456",
  });

  assert.deepEqual(transitions, [["PENDING_PAYMENT", "PAID"], ["PAID", "FULFILLING"]]);
  assert.equal(ledgerCalls.length, 1);
  assert.equal(ledgerCalls[0].amount, 100000);
  assert.equal(result.status, "FULFILLING");
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO outbox_events") && call.sql.includes("event_key")).length, 1);
  assert.equal(calls.some((call) => call.sql.includes("INSERT INTO tickets")), false);
});

test("payment validation permits only PENDING_PAYMENT before a new charge", () => {
  const { validatePaymentAgainstOrder } = require("../src/services/paymentValidation");
  const payment = { orderCode: "VTK-1", transactionId: "txn-1", amount: 100000, currency: "VND", status: "PAID" };
  assert.doesNotThrow(() => validatePaymentAgainstOrder(
    { order_code: "VTK-1", final_amount: 100000, status: "PENDING_PAYMENT" },
    payment
  ));
  assert.throws(() => validatePaymentAgainstOrder(
    { order_code: "VTK-1", final_amount: 100000, status: "FULFILLING" },
    payment
  ), /not payable/i);
  assert.throws(() => validatePaymentAgainstOrder(
    { order_code: "VTK-1", final_amount: 100000, status: "PENDING_PAYMENT", expires_at: "2020-01-01" },
    payment
  ), /expired/i);
});

test("rejected payment mismatch is persisted to the back-office queue without raw payload", async () => {
  const { PaymentService } = require("../src/services/payment.service");
  const operationalCalls = [];
  const connection = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async query(sql) {
      if (sql.includes("FROM orders o")) return [[{
        id: "order-1", order_code: "VTK-1", status: "PENDING_PAYMENT", status_version: 0,
        final_amount: 100000, event_id: "event-1", user_id: "user-1",
        user_email: "user@example.com", event_name: "Event",
        wallet_address: "0x0000000000000000000000000000000000000001",
      }], []];
      if (sql.includes("FROM webhook_receipts")) return [[{
        status: "PROCESSING", payload_hash: "mismatch-hash", response_payload: null,
      }], []];
      return [{ affectedRows: 1 }, []];
    },
  };
  const pool = {
    async getConnection() { return connection; },
    async query(sql, params) { operationalCalls.push({ sql, params }); return [{ affectedRows: 1 }, []]; },
  };
  await assert.rejects(() => new PaymentService({ pool }).processPaymentWebhook({
    orderCode: "VTK-1", transactionId: "txn-wrong", amount: 90000, currency: "VND",
    status: "PAID", paymentMethod: "PAYOS", rawBodyHash: "mismatch-hash", providerOrderCode: "123456",
    rawPayload: { secret: "must-not-be-recorded" },
  }), /amount/i);
  assert.equal(operationalCalls.length, 1);
  assert.match(operationalCalls[0].sql, /operational_issues/);
  assert.equal(JSON.stringify(operationalCalls).includes("must-not-be-recorded"), false);
});
