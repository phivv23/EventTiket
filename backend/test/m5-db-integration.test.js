const test = require("node:test");
const assert = require("node:assert/strict");
const { after } = require("node:test");

const integrationTest = process.env.M5_INTEGRATION_DB === "1" ? test : test.skip;
let integrationPool;
let integrationQueue;
let integrationRedis;
after(async () => {
  if (integrationQueue) await integrationQueue.close();
  if (integrationRedis) await integrationRedis.quit();
  if (integrationPool) await integrationPool.end();
});

integrationTest("M5 DB flow: one buyer, escrow, chain settlement, compensation, refund and seller payout", async () => {
  process.env.PROCESS_ROLE = "api";
  const pool = require("../src/config/database");
  integrationPool = pool;
  const marketplaceService = require("../src/services/marketplace.service");
  const resaleSettlementService = require("../src/services/resale-settlement.service");
  const { finalizeWeb2, blockchainQueue } = require("../src/queue/blockchain.queue");
  integrationQueue = blockchainQueue;
  integrationRedis = require("../src/config/redis");

  const ids = {
    organizer: "m5-organizer", seller: "m5-seller", buyerA: "m5-buyer-a", buyerB: "m5-buyer-b", admin: "m5-admin",
    venue: "m5-venue", event: "m5-event", category: "m5-category", rttA: "m5-rtt-a", rttB: "m5-rtt-b",
    rttCancel: "m5-rtt-cancel", rttExpire: "m5-rtt-expire", rttUsed: "m5-rtt-used",
  };
  await pool.query(
    `INSERT INTO users (id,email,password_hash,full_name,role,status,email_verified) VALUES
     (?, 'm5-organizer@example.com','hash','M5 Organizer','ORGANIZER','ACTIVE',1),
     (?, 'm5-seller@example.com','hash','M5 Seller','CUSTOMER','ACTIVE',1),
     (?, 'm5-buyer-a@example.com','hash','M5 Buyer A','CUSTOMER','ACTIVE',1),
     (?, 'm5-buyer-b@example.com','hash','M5 Buyer B','CUSTOMER','ACTIVE',1),
     (?, 'm5-admin@example.com','hash','M5 Admin','ADMIN','ACTIVE',1)`,
    [ids.organizer, ids.seller, ids.buyerA, ids.buyerB, ids.admin]
  );
  await pool.query(
    `INSERT INTO wallets (id,user_id,address,wallet_type,status) VALUES
     ('m5-wallet-seller', ?, '0x0000000000000000000000000000000000000501','CUSTODIAL','ACTIVE'),
     ('m5-wallet-buyer-a', ?, '0x0000000000000000000000000000000000000502','CUSTODIAL','ACTIVE'),
     ('m5-wallet-buyer-b', ?, '0x0000000000000000000000000000000000000503','CUSTODIAL','ACTIVE')`,
    [ids.seller, ids.buyerA, ids.buyerB]
  );
  await pool.query("INSERT INTO venues (id,name,location,total_capacity) VALUES (?, 'M5 Venue','Hanoi',100)", [ids.venue]);
  await pool.query(
    `INSERT INTO events (id,organizer_id,venue_id,name,slug,start_at,end_at,sales_status,event_status)
     VALUES (?, ?, ?, 'M5 Event','m5-event',DATE_ADD(NOW(),INTERVAL 10 DAY),DATE_ADD(NOW(),INTERVAL 11 DAY),'GENERAL_SALE','SCHEDULED')`,
    [ids.event, ids.organizer, ids.venue]
  );
  await pool.query(
    `INSERT INTO ticket_categories (id,event_id,name,base_price,total_inventory,available_inventory,max_per_order,max_per_user)
     VALUES (?, ?, 'M5 Ticket',100000,10,10,4,4)`, [ids.category, ids.event]
  );
  await pool.query(
    `INSERT INTO event_resale_policies
     (id,event_id,resale_enabled,max_price_multiplier,platform_fee_percent,organizer_royalty_percent,max_resale_count,cooldown_hours,transfer_enabled)
     VALUES ('m5-policy', ?, 1, 1.10, 5, 2.5, 2, 0, 1)`, [ids.event]
  );
  await pool.query(
    `INSERT INTO rtts (id,event_id,category_id,token_id,owner_wallet,status) VALUES
     (?, ?, ?, 501, '0x0000000000000000000000000000000000000501','MINTED'),
     (?, ?, ?, 502, '0x0000000000000000000000000000000000000501','MINTED'),
     (?, ?, ?, 503, '0x0000000000000000000000000000000000000501','MINTED'),
     (?, ?, ?, 504, '0x0000000000000000000000000000000000000501','MINTED'),
     (?, ?, ?, 505, '0x0000000000000000000000000000000000000501','CONVERTED_TO_TICKET')`,
    [
      ids.rttA, ids.event, ids.category, ids.rttB, ids.event, ids.category,
      ids.rttCancel, ids.event, ids.category, ids.rttExpire, ids.event, ids.category,
      ids.rttUsed, ids.event, ids.category,
    ]
  );

  const listing = await marketplaceService.listAsset(ids.seller, { assetType: "RTT", assetId: ids.rttA, listingPrice: 110000 });
  assert.equal(listing.status, "PENDING_CHAIN");
  await assert.rejects(marketplaceService.buyResaleAsset(ids.buyerA, listing.listingId, "m5-before-chain"), /no longer active/i);
  const [[listingOutbox]] = await pool.query("SELECT id FROM outbox_events WHERE aggregate_id = ? AND event_type = 'LIST_MARKETPLACE_ASSET'", [listing.listingId]);
  await pool.query("UPDATE outbox_events SET status = 'PROCESSING' WHERE id = ?", [listingOutbox.id]);
  await finalizeWeb2("LIST_MARKETPLACE_ASSET", { listingId: listing.listingId, rttId: ids.rttA }, {
    chainListingId: 51, txHash: "0x" + "1".repeat(64),
  }, listingOutbox.id);
  const competitors = await Promise.allSettled([
    marketplaceService.buyResaleAsset(ids.buyerA, listing.listingId, "m5-race-a"),
    marketplaceService.buyResaleAsset(ids.buyerB, listing.listingId, "m5-race-b"),
  ]);
  assert.equal(competitors.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(competitors.filter((result) => result.status === "rejected").length, 1);
  const reserved = competitors.find((result) => result.status === "fulfilled").value;
  const buyerId = reserved.resaleOrderId === competitors[0].value?.resaleOrderId ? ids.buyerA : ids.buyerB;
  assert.equal((await marketplaceService.buyResaleAsset(buyerId, listing.listingId, buyerId === ids.buyerA ? "m5-race-a" : "m5-race-b")).idempotent, true);

  const providerCode = reserved.orderCode.replace(/\D/g, "");
  await pool.query(
    `INSERT INTO resale_payment_attempts
     (id,resale_order_id,provider,provider_order_code,amount,currency,status,expires_at)
     VALUES ('m5-attempt-a', ?, 'PAYOS', ?, 110000, 'VND', 'PENDING', DATE_ADD(NOW(),INTERVAL 10 MINUTE))`,
    [reserved.resaleOrderId, providerCode]
  );
  await assert.rejects(
    resaleSettlementService.processPaymentWebhook({
      providerOrderCode: providerCode, transactionId: "m5-payos-mismatch", amount: 109999,
      currency: "VND", status: "PAID", rawBodyHash: "c".repeat(64), rawPayload: { code: "00" },
    }),
    (error) => error.code === "RESALE_PAYMENT_MISMATCH"
  );
  const [[rejectedReceipt], [mismatchIssue]] = await Promise.all([
    pool.query(
      "SELECT status,response_payload FROM resale_webhook_receipts WHERE transaction_id = 'm5-payos-mismatch'"
    ),
    pool.query(
      "SELECT status FROM operational_issues WHERE issue_key = ?",
      [`RESALE_PAYMENT_MISMATCH:${reserved.resaleOrderId}:m5-payos-mismatch`]
    ),
  ]);
  assert.equal(rejectedReceipt[0].status, "REJECTED");
  assert.equal(rejectedReceipt[0].response_payload.code, "RESALE_PAYMENT_MISMATCH");
  assert.equal(mismatchIssue[0].status, "OPEN");
  const paid = await resaleSettlementService.processPaymentWebhook({
    providerOrderCode: providerCode, transactionId: "m5-payos-success", amount: 110000,
    currency: "VND", status: "PAID", rawBodyHash: "a".repeat(64), rawPayload: { code: "00" },
  });
  assert.equal(paid.status, "PENDING_CHAIN");
  assert.deepEqual(await resaleSettlementService.processPaymentWebhook({
    providerOrderCode: providerCode, transactionId: "m5-payos-success", amount: 110000,
    currency: "VND", status: "PAID", rawBodyHash: "a".repeat(64), rawPayload: { code: "00" },
  }), paid);

  const [[outbox]] = await pool.query("SELECT id FROM outbox_events WHERE aggregate_id = ?", [reserved.resaleOrderId]);
  await pool.query("UPDATE outbox_events SET status = 'PROCESSING' WHERE id = ?", [outbox.id]);
  await finalizeWeb2("EXECUTE_OPERATOR_SALE", {
    resaleOrderId: reserved.resaleOrderId, listingId: listing.listingId, rttId: ids.rttA,
  }, { txHash: "0x" + "5".repeat(64) }, outbox.id);
  const [[settled], [settledRtt]] = await Promise.all([
    pool.query("SELECT status,payout_status,seller_net_amount FROM resale_orders WHERE id = ?", [reserved.resaleOrderId]),
    pool.query("SELECT status,owner_wallet,pending_owner_wallet FROM rtts WHERE id = ?", [ids.rttA]),
  ]);
  assert.deepEqual({ status: settled[0].status, payout: settled[0].payout_status }, { status: "SETTLED", payout: "ELIGIBLE" });
  assert.equal(settledRtt[0].status, "MINTED");
  assert.equal(settledRtt[0].pending_owner_wallet, null);

  const approved = await resaleSettlementService.approvePayout(ids.admin, reserved.resaleOrderId, { idempotencyKey: "m5-payout-a" });
  assert.equal(approved.status, "APPROVED");
  assert.equal((await resaleSettlementService.approvePayout(ids.admin, reserved.resaleOrderId, { idempotencyKey: "m5-payout-a" })).idempotent, true);
  const payout = await resaleSettlementService.completePayout(ids.admin, reserved.resaleOrderId, { providerReference: "m5-bank-payout-1", paymentProof: "sandbox-proof" });
  assert.equal(payout.status, "PAID");
  assert.equal((await resaleSettlementService.completePayout(ids.admin, reserved.resaleOrderId, { providerReference: "m5-bank-payout-1" })).idempotent, true);
  await assert.rejects(
    resaleSettlementService.completePayout(ids.admin, reserved.resaleOrderId, { providerReference: "different-payout-reference" }),
    /reference/i
  );

  const listingB = await marketplaceService.listAsset(ids.seller, { assetType: "RTT", assetId: ids.rttB, listingPrice: 100000 });
  const [[listingOutboxB]] = await pool.query("SELECT id FROM outbox_events WHERE aggregate_id = ? AND event_type = 'LIST_MARKETPLACE_ASSET'", [listingB.listingId]);
  await pool.query("UPDATE outbox_events SET status = 'PROCESSING' WHERE id = ?", [listingOutboxB.id]);
  await finalizeWeb2("LIST_MARKETPLACE_ASSET", { listingId: listingB.listingId, rttId: ids.rttB }, {
    chainListingId: 52, txHash: "0x" + "2".repeat(64),
  }, listingOutboxB.id);
  const reservedB = await marketplaceService.buyResaleAsset(ids.buyerA, listingB.listingId, "m5-refund-reserve");
  const providerCodeB = reservedB.orderCode.replace(/\D/g, "");
  await pool.query(
    `INSERT INTO resale_payment_attempts
     (id,resale_order_id,provider,provider_order_code,amount,currency,status,expires_at)
     VALUES ('m5-attempt-b', ?, 'PAYOS', ?, 100000, 'VND', 'PENDING', DATE_ADD(NOW(),INTERVAL 10 MINUTE))`,
    [reservedB.resaleOrderId, providerCodeB]
  );
  await resaleSettlementService.processPaymentWebhook({
    providerOrderCode: providerCodeB, transactionId: "m5-payos-refund", amount: 100000,
    currency: "VND", status: "PAID", rawBodyHash: "b".repeat(64), rawPayload: { code: "00" },
  });
  await resaleSettlementService.markChainFailure(reservedB.resaleOrderId, "sandbox RPC exhausted retries");
  const refund = await resaleSettlementService.completeRefund(ids.admin, reservedB.resaleOrderId, {
    idempotencyKey: "m5-refund-1", providerReference: "m5-payos-refund-1", reason: "Chain transfer failed after retries",
  });
  assert.equal(refund.status, "COMPLETED");
  assert.equal((await resaleSettlementService.completeRefund(ids.admin, reservedB.resaleOrderId, {
    idempotencyKey: "m5-refund-1", providerReference: "m5-payos-refund-1", reason: "Chain transfer failed after retries",
  })).idempotent, true);
  await assert.rejects(
    resaleSettlementService.completeRefund(ids.admin, reservedB.resaleOrderId, {
      idempotencyKey: "m5-refund-1", providerReference: "different-refund-reference", reason: "Chain transfer failed after retries",
    }), /reference/i
  );
  const [[refunded], [restoredListing], [restoredRtt]] = await Promise.all([
    pool.query("SELECT status FROM resale_orders WHERE id = ?", [reservedB.resaleOrderId]),
    pool.query("SELECT status,reserved_order_id FROM listings WHERE id = ?", [listingB.listingId]),
    pool.query("SELECT status,pending_owner_wallet FROM rtts WHERE id = ?", [ids.rttB]),
  ]);
  assert.equal(refunded[0].status, "REFUNDED");
  assert.deepEqual({ status: restoredListing[0].status, reservation: restoredListing[0].reserved_order_id }, { status: "ACTIVE", reservation: null });
  assert.deepEqual({ status: restoredRtt[0].status, pending: restoredRtt[0].pending_owner_wallet }, { status: "LISTED", pending: null });

  const listingCancel = await marketplaceService.listAsset(ids.seller, { assetType: "RTT", assetId: ids.rttCancel, listingPrice: 100000 });
  const [[cancelListOutbox]] = await pool.query("SELECT id FROM outbox_events WHERE aggregate_id = ? AND event_type = 'LIST_MARKETPLACE_ASSET'", [listingCancel.listingId]);
  await pool.query("UPDATE outbox_events SET status = 'PROCESSING' WHERE id = ?", [cancelListOutbox.id]);
  await finalizeWeb2("LIST_MARKETPLACE_ASSET", { listingId: listingCancel.listingId, rttId: ids.rttCancel }, { chainListingId: 53, txHash: "0x" + "3".repeat(64) }, cancelListOutbox.id);
  const cancelRequested = await marketplaceService.cancelListing(ids.seller, listingCancel.listingId);
  assert.deepEqual({ status: cancelRequested.status, action: cancelRequested.pendingAction }, { status: "PENDING_CHAIN", action: "CANCEL" });
  const [[cancelOutbox]] = await pool.query("SELECT id FROM outbox_events WHERE aggregate_id = ? AND event_type = 'CANCEL_MARKETPLACE_LISTING'", [listingCancel.listingId]);
  await pool.query("UPDATE outbox_events SET status = 'PROCESSING' WHERE id = ?", [cancelOutbox.id]);
  await finalizeWeb2("CANCEL_MARKETPLACE_LISTING", { listingId: listingCancel.listingId, rttId: ids.rttCancel }, { txHash: "0x" + "4".repeat(64) }, cancelOutbox.id);
  const [[cancelledListing], [cancelledRtt]] = await Promise.all([
    pool.query("SELECT status,pending_action FROM listings WHERE id = ?", [listingCancel.listingId]),
    pool.query("SELECT status FROM rtts WHERE id = ?", [ids.rttCancel]),
  ]);
  assert.deepEqual({ status: cancelledListing[0].status, action: cancelledListing[0].pending_action }, { status: "CANCELLED", action: null });
  assert.equal(cancelledRtt[0].status, "MINTED");

  const listingExpire = await marketplaceService.listAsset(ids.seller, { assetType: "RTT", assetId: ids.rttExpire, listingPrice: 100000 });
  const [[expireListOutbox]] = await pool.query("SELECT id FROM outbox_events WHERE aggregate_id = ? AND event_type = 'LIST_MARKETPLACE_ASSET'", [listingExpire.listingId]);
  await pool.query("UPDATE outbox_events SET status = 'PROCESSING' WHERE id = ?", [expireListOutbox.id]);
  await finalizeWeb2("LIST_MARKETPLACE_ASSET", { listingId: listingExpire.listingId, rttId: ids.rttExpire }, { chainListingId: 54, txHash: "0x" + "5".repeat(64) }, expireListOutbox.id);
  const expiring = await marketplaceService.buyResaleAsset(ids.buyerA, listingExpire.listingId, "m5-expiring-reservation");
  await pool.query("UPDATE resale_orders SET expires_at = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE id = ?", [expiring.resaleOrderId]);
  assert.equal((await resaleSettlementService.expireReservations()).expired, 1);
  const [[expiredOrder], [expiredListing]] = await Promise.all([
    pool.query("SELECT status FROM resale_orders WHERE id = ?", [expiring.resaleOrderId]),
    pool.query("SELECT status,reserved_order_id FROM listings WHERE id = ?", [listingExpire.listingId]),
  ]);
  assert.equal(expiredOrder[0].status, "EXPIRED");
  assert.deepEqual({ status: expiredListing[0].status, reservation: expiredListing[0].reserved_order_id }, { status: "ACTIVE", reservation: null });

  await assert.rejects(
    marketplaceService.listAsset(ids.seller, { assetType: "RTT", assetId: ids.rttUsed, listingPrice: 100000 }),
    /not eligible/i
  );
  const [imbalances] = await pool.query(
    `SELECT lt.id FROM ledger_transactions lt JOIN ledger_entries le ON le.ledger_transaction_id = lt.id
     WHERE lt.reference_type LIKE 'RESALE_%'
     GROUP BY lt.id HAVING SUM(CASE WHEN le.direction='DEBIT' THEN le.amount ELSE 0 END)
       <> SUM(CASE WHEN le.direction='CREDIT' THEN le.amount ELSE 0 END)`
  );
  assert.equal(imbalances.length, 0);
});
