const test = require("node:test");
const assert = require("node:assert/strict");
const { after } = require("node:test");

const integrationTest = process.env.M2_INTEGRATION_DB === "1" ? test : test.skip;
let integrationPool;
after(async () => {
  if (integrationPool) await integrationPool.end();
});

integrationTest("M2 DB flow: payment, duplicate, mismatch, expiry, ledger and refund", async () => {
  const pool = require("../src/config/database");
  integrationPool = pool;
  const { PaymentService } = require("../src/services/payment.service");
  const { RefundService } = require("../src/services/refund.service");
  const paymentService = new PaymentService({
    pool,
    emailService: { async sendOrderConfirmationEmail() {} },
  });
  const refundService = new RefundService({ pool });

  const userId = "m2-user";
  const organizerId = "m2-organizer";
  const adminId = "m2-admin";
  const eventId = "m2-event";
  const categoryId = "m2-category";
  const venueId = "m2-venue";
  await pool.query(
    `INSERT INTO users (id,email,password_hash,full_name,role,status,email_verified) VALUES
     (?, 'm2-user@example.com', 'hash', 'M2 User', 'CUSTOMER', 'ACTIVE', 1),
     (?, 'm2-organizer@example.com', 'hash', 'M2 Organizer', 'ORGANIZER', 'ACTIVE', 1),
     (?, 'm2-admin@example.com', 'hash', 'M2 Admin', 'ADMIN', 'ACTIVE', 1)`,
    [userId, organizerId, adminId]
  );
  await pool.query(
    "INSERT INTO wallets (id,user_id,address,wallet_type,status) VALUES ('m2-wallet', ?, '0x00000000000000000000000000000000000000a2', 'CUSTODIAL', 'ACTIVE')",
    [userId]
  );
  await pool.query("INSERT INTO venues (id,name,location,total_capacity) VALUES (?, 'M2 Venue', 'Hanoi', 10)", [venueId]);
  await pool.query(
    `INSERT INTO events (id,organizer_id,venue_id,name,slug,start_at,end_at,sales_status,event_status)
     VALUES (?, ?, ?, 'M2 Event', 'm2-event', DATE_ADD(NOW(), INTERVAL 1 DAY), DATE_ADD(NOW(), INTERVAL 2 DAY), 'GENERAL_SALE', 'SCHEDULED')`,
    [eventId, organizerId, venueId]
  );
  await pool.query(
    `INSERT INTO ticket_categories (id,event_id,name,base_price,total_inventory,available_inventory,max_per_order,max_per_user)
     VALUES (?, ?, 'M2 Ticket', 100000, 10, 7, 4, 4)`,
    [categoryId, eventId]
  );

  async function seedOrder(id, code, expiresExpression = "DATE_ADD(NOW(), INTERVAL 15 MINUTE)") {
    await pool.query(
      `INSERT INTO orders (id,order_code,user_id,event_id,total_amount,final_amount,status,expires_at)
       VALUES (?, ?, ?, ?, 100000, 100000, 'PENDING_PAYMENT', ${expiresExpression})`,
      [id, code, userId, eventId]
    );
    await pool.query(
      `INSERT INTO order_items (id,order_id,category_id,unit_price,quantity,subtotal)
       VALUES (?, ?, ?, 100000, 1, 100000)`,
      [`item-${id}`, id, categoryId]
    );
    await pool.query(
      `INSERT INTO rtbs (id,order_id,event_id,category_id,owner_wallet,original_price,status,issued_at,expires_at)
       VALUES (?, ?, ?, ?, '0x00000000000000000000000000000000000000a2', 100000, 'DRAFT', NOW(), DATE_ADD(NOW(), INTERVAL 90 DAY))`,
      [`rtb-${id}`, id, eventId, categoryId]
    );
  }

  await seedOrder("m2-order-paid", "M2-PAID-1001");
  const webhook = {
    orderCode: "M2-PAID-1001", transactionId: "m2-payos-txn-1", amount: 100000,
    currency: "VND", status: "PAID", paymentMethod: "PAYOS",
    rawBodyHash: "a".repeat(64), providerOrderCode: "900001",
  };
  const paid = await paymentService.processPaymentWebhook(webhook);
  assert.equal(paid.status, "FULFILLING");
  for (let index = 0; index < 10; index += 1) {
    assert.equal((await paymentService.processPaymentWebhook(webhook)).status, "FULFILLING");
  }
  const [[paymentCount]] = await pool.query("SELECT COUNT(*) AS count FROM payments WHERE order_id = 'm2-order-paid'");
  const [[outboxCount]] = await pool.query("SELECT COUNT(*) AS count FROM outbox_events WHERE aggregate_id = 'rtb-m2-order-paid'");
  assert.equal(Number(paymentCount.count), 1);
  assert.equal(Number(outboxCount.count), 1);

  const [imbalances] = await pool.query(
    `SELECT lt.id FROM ledger_transactions lt JOIN ledger_entries le ON le.ledger_transaction_id = lt.id
     GROUP BY lt.id HAVING SUM(CASE WHEN le.direction='DEBIT' THEN le.amount ELSE 0 END)
      <> SUM(CASE WHEN le.direction='CREDIT' THEN le.amount ELSE 0 END)`
  );
  assert.equal(imbalances.length, 0);

  await seedOrder("m2-order-wrong", "M2-WRONG-1002");
  await assert.rejects(() => paymentService.processPaymentWebhook({
    ...webhook, orderCode: "M2-WRONG-1002", transactionId: "m2-payos-wrong", amount: 90000,
    rawBodyHash: "b".repeat(64), providerOrderCode: "900002",
  }), /amount/i);
  const [[wrongPayments]] = await pool.query("SELECT COUNT(*) AS count FROM payments WHERE order_id = 'm2-order-wrong'");
  assert.equal(Number(wrongPayments.count), 0);

  await seedOrder("m2-order-expired", "M2-EXPIRED-1003", "DATE_SUB(NOW(), INTERVAL 1 MINUTE)");
  await assert.rejects(() => paymentService.processPaymentWebhook({
    ...webhook, orderCode: "M2-EXPIRED-1003", transactionId: "m2-payos-expired",
    rawBodyHash: "c".repeat(64), providerOrderCode: "900003",
  }), /expired/i);
  await pool.query("UPDATE ticket_categories SET available_inventory = 6 WHERE id = ?", [categoryId]);
  const { OrderCleanupService } = require("../src/services/orderCleanup.service");
  const cleanupOptions = { pool, redis: { async del() {} }, logger: { info() {}, error() {} } };
  const cleanupResults = await Promise.all([
    new OrderCleanupService(cleanupOptions).cleanupExpiredOrders(),
    new OrderCleanupService(cleanupOptions).cleanupExpiredOrders(),
  ]);
  assert.equal(cleanupResults.reduce((sum, result) => sum + result.expired, 0), 1);
  const [[expiredOrder]] = await pool.query(
    "SELECT status, inventory_released_at FROM orders WHERE id = 'm2-order-expired'"
  );
  const [[restoredCategory]] = await pool.query(
    "SELECT available_inventory FROM ticket_categories WHERE id = ?",
    [categoryId]
  );
  assert.equal(expiredOrder.status, "EXPIRED");
  assert.ok(expiredOrder.inventory_released_at);
  assert.equal(Number(restoredCategory.available_inventory), 7);
  assert.equal((await new OrderCleanupService(cleanupOptions).cleanupExpiredOrders()).expired, 0);

  const requested = await refundService.requestRefund({
    orderId: "m2-order-paid", amount: 100000, reason: "Integration refund",
    requestedBy: userId, requesterRole: "CUSTOMER", idempotencyKey: "m2-refund-request-1",
  });
  assert.equal(requested.status, "REQUESTED");
  const duplicateRefund = await refundService.requestRefund({
    orderId: "m2-order-paid", amount: 100000, reason: "Integration refund",
    requestedBy: userId, requesterRole: "CUSTOMER", idempotencyKey: "m2-refund-request-1",
  });
  assert.equal(duplicateRefund.refundId, requested.refundId);
  assert.equal(duplicateRefund.idempotent, true);
  const completed = await refundService.completeRefund({
    refundId: requested.refundId, approverId: adminId, providerReference: "m2-refund-provider-1",
  });
  assert.equal(completed.status, "COMPLETED");
  const [[refundedOrder]] = await pool.query("SELECT status FROM orders WHERE id = 'm2-order-paid'");
  assert.equal(refundedOrder.status, "REFUNDED");

});
