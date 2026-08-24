const test = require("node:test");
const assert = require("node:assert/strict");

test("verified payment writes a receipt and one payment/outbox transaction", async () => {
  const { PaymentService } = require("../src/services/payment.service");
  const calls = [];
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM orders o") && sql.includes("FOR UPDATE")) {
        return [[{
          id: "order-1",
          order_code: "VTK-1",
          final_amount: "100000",
          status: "PENDING_PAYMENT",
          status_version: 0,
          user_email: "user@example.com",
          user_id: "user-1",
          event_name: "Event",
          event_id: "event-1",
          wallet_address: "0x0000000000000000000000000000000000000001",
        }], []];
      }
      if (sql.includes("FROM webhook_receipts") && sql.includes("FOR UPDATE")) {
        return [[{ status: "PROCESSING", payload_hash: "payload-hash", response_payload: null }], []];
      }
      if (sql.includes("SELECT * FROM rtbs")) {
        return [[{ id: "rtb-1", category_id: "category-1", original_price: "100000", expires_at: "2026-12-01" }], []];
      }
      return [[], []];
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const service = new PaymentService({
    pool: { async getConnection() { return connection; } },
    emailService: { async sendOrderConfirmationEmail() {} },
    lifecycleService: { async transition(_connection, order, status) { return { ...order, status, status_version: Number(order.status_version || 0) + 1 }; } },
    ledgerService: { async postCharge() {} },
  });

  const result = await service.processPaymentWebhook({
    orderCode: "VTK-1",
    transactionId: "payos-transaction-1",
    amount: 100000,
    currency: "VND",
    status: "PAID",
    paymentMethod: "PAYOS",
    rawPayload: { sensitive: "must-not-be-persisted" },
    rawBodyHash: "payload-hash",
    providerOrderCode: "123456",
  });

  assert.equal(result.status, "FULFILLING");
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO payments")).length, 1);
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO outbox_events")).length, 1);
  assert.equal(calls.filter((call) => call.sql.includes("INSERT IGNORE INTO webhook_receipts")).length, 1);
  assert.equal(calls.filter((call) => call.sql.includes("UPDATE webhook_receipts") && call.sql.includes("PROCESSED")).length, 1);
  assert.equal(calls.filter((call) => call.sql.includes("UPDATE payment_attempts") && call.sql.includes("PAID")).length, 1);
  assert.ok(!JSON.stringify(calls).includes("must-not-be-persisted"));
});

test("processed receipt returns its stored response without another payment", async () => {
  const { PaymentService } = require("../src/services/payment.service");
  const calls = [];
  const storedResponse = { success: true, paymentId: "payment-1", status: "PAID" };
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("FROM orders o") && sql.includes("FOR UPDATE")) {
        return [[{
          id: "order-1", order_code: "VTK-1", final_amount: "100000", status: "PAID",
          user_email: "user@example.com", user_id: "user-1", event_name: "Event",
          event_id: "event-1", wallet_address: "0x0000000000000000000000000000000000000001",
        }], []];
      }
      if (sql.includes("FROM webhook_receipts") && sql.includes("FOR UPDATE")) {
        return [[{ status: "PROCESSED", payload_hash: "payload-hash", response_payload: JSON.stringify(storedResponse) }], []];
      }
      return [[], []];
    },
    async commit() {}, async rollback() {}, release() {},
  };
  const service = new PaymentService({ pool: { async getConnection() { return connection; } }, emailService: {} });
  const result = await service.processPaymentWebhook({
    orderCode: "VTK-1", transactionId: "payos-transaction-1", amount: 100000,
    currency: "VND", status: "PAID", paymentMethod: "PAYOS",
    rawBodyHash: "payload-hash", providerOrderCode: "123456",
  });
  assert.deepEqual(result, storedResponse);
  assert.equal(calls.some((call) => call.sql.includes("INSERT INTO payments")), false);
});

test("one hundred identical webhooks create exactly one payment and one outbox event", async () => {
  const { PaymentService } = require("../src/services/payment.service");
  const state = {
    orderStatus: "PENDING_PAYMENT",
    orderVersion: 0,
    receipt: null,
    paymentInserts: 0,
    outboxInserts: 0,
  };
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) {
      if (sql.includes("FROM orders o") && sql.includes("FOR UPDATE")) {
        return [[{
          id: "order-1", order_code: "VTK-1", final_amount: "100000", status: state.orderStatus,
          status_version: state.orderVersion,
          user_email: "user@example.com", user_id: "user-1", event_name: "Event",
          event_id: "event-1", wallet_address: "0x0000000000000000000000000000000000000001",
          payos_order_code: "123456",
        }], []];
      }
      if (sql.includes("INSERT IGNORE INTO webhook_receipts")) {
        if (!state.receipt) state.receipt = { status: "PROCESSING", payload_hash: params[3], response_payload: null };
        return [{ affectedRows: state.receipt.status === "PROCESSING" ? 1 : 0 }, []];
      }
      if (sql.includes("FROM webhook_receipts") && sql.includes("FOR UPDATE")) return [[state.receipt], []];
      if (sql.includes("INSERT INTO payments")) state.paymentInserts += 1;
      if (sql.includes("SELECT * FROM rtbs")) {
        return [[{ id: "rtb-1", category_id: "category-1", original_price: "100000", expires_at: "2026-12-01" }], []];
      }
      if (sql.includes("INSERT INTO outbox_events")) state.outboxInserts += 1;
      if (sql.includes("UPDATE webhook_receipts") && sql.includes("PROCESSED")) {
        const responsePayload = params.length === 3 ? params[1] : params[0];
        state.receipt = { ...state.receipt, status: "PROCESSED", response_payload: responsePayload };
      }
      return [[], []];
    },
    async commit() {}, async rollback() {}, release() {},
  };
  const service = new PaymentService({
    pool: { async getConnection() { return connection; } },
    emailService: { async sendOrderConfirmationEmail() {} },
    lifecycleService: { async transition(_connection, order, status) {
      state.orderStatus = status;
      state.orderVersion += 1;
      return { ...order, status, status_version: state.orderVersion };
    } },
    ledgerService: { async postCharge() {} },
  });
  const webhook = {
    orderCode: "VTK-1", transactionId: "payos-transaction-1", amount: 100000,
    currency: "VND", status: "PAID", paymentMethod: "PAYOS",
    rawBodyHash: "payload-hash", providerOrderCode: "123456",
  };

  for (let index = 0; index < 100; index += 1) await service.processPaymentWebhook(webhook);

  assert.equal(state.paymentInserts, 1);
  assert.equal(state.outboxInserts, 1);
  assert.equal(state.receipt.status, "PROCESSED");
});
