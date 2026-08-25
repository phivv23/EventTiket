const crypto = require("node:crypto");
const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");
const ledgerService = require("./ledger.service");
const {
  assertResaleTransition,
  validateResalePayment,
  assertSellerPayoutEligible,
} = require("../domain/resale");
const { createHttpError } = require("../utils/httpError");

function publicOrder(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderCode: row.order_code,
    listingId: row.listing_id,
    eventId: row.event_id,
    buyerUserId: row.buyer_user_id,
    sellerUserId: row.seller_user_id,
    grossAmount: Number(row.gross_amount),
    platformFeeAmount: Number(row.platform_fee_amount),
    organizerRoyaltyAmount: Number(row.organizer_royalty_amount),
    sellerNetAmount: Number(row.seller_net_amount),
    currency: row.currency,
    status: row.status,
    payoutStatus: row.payout_status,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    settledAt: row.settled_at,
    failureCode: row.failure_code,
  };
}

class ResaleSettlementService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.ledgerService = options.ledgerService || ledgerService;
  }

  async getAuthorizedOrder(orderId, user) {
    const [rows] = await this.pool.query("SELECT * FROM resale_orders WHERE id = ?", [orderId]);
    if (!rows.length) throw createHttpError(404, "Resale order not found", "RESALE_ORDER_NOT_FOUND");
    const order = rows[0];
    const isParty = [order.buyer_user_id, order.seller_user_id].includes(user.userId);
    if (!isParty && user.role !== "ADMIN") throw createHttpError(403, "Resale order access denied", "FORBIDDEN");
    return publicOrder(order);
  }

  async listMine(userId) {
    const [rows] = await this.pool.query(
      `SELECT ro.*, e.name event_name FROM resale_orders ro
       JOIN events e ON e.id = ro.event_id
       WHERE ro.buyer_user_id = ? OR ro.seller_user_id = ? ORDER BY ro.created_at DESC LIMIT 100`,
      [userId, userId]
    );
    return rows.map(publicOrder);
  }

  async listOperations(limit = 100) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 100, 500));
    const [rows] = await this.pool.query(
      `SELECT ro.*, e.name event_name, buyer.email buyer_email, seller.email seller_email,
              rr.id refund_id, rr.status refund_status, rp.id payout_id, rp.status payout_record_status
       FROM resale_orders ro
       JOIN events e ON e.id = ro.event_id
       JOIN users buyer ON buyer.id = ro.buyer_user_id
       JOIN users seller ON seller.id = ro.seller_user_id
       LEFT JOIN resale_refunds rr ON rr.resale_order_id = ro.id
       LEFT JOIN resale_payouts rp ON rp.resale_order_id = ro.id
       WHERE ro.status IN ('COMPENSATING','REFUND_PENDING','SETTLED')
         AND (ro.status <> 'SETTLED' OR ro.payout_status IN ('ELIGIBLE','APPROVED','FAILED'))
       ORDER BY FIELD(ro.status,'REFUND_PENDING','COMPENSATING','SETTLED'), ro.updated_at ASC LIMIT ?`,
      [safeLimit]
    );
    return rows.map((row) => ({
      ...publicOrder(row),
      eventName: row.event_name,
      buyerEmail: row.buyer_email,
      sellerEmail: row.seller_email,
      refundId: row.refund_id,
      refundStatus: row.refund_status,
      payoutId: row.payout_id,
      payoutRecordStatus: row.payout_record_status,
    }));
  }

  async recordRejectedPaymentWebhook(input, payloadHash, error) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [orders] = await connection.query(
        `SELECT ro.id FROM resale_payment_attempts rpa
         JOIN resale_orders ro ON ro.id = rpa.resale_order_id
         WHERE rpa.provider = 'PAYOS' AND rpa.provider_order_code = ? LIMIT 1 FOR UPDATE`,
        [input.providerOrderCode]
      );
      if (!orders.length) {
        await connection.rollback();
        return false;
      }
      const orderId = orders[0].id;
      const receiptKey = `PAYOS:RESALE:${input.transactionId}`;
      const response = { code: error.code, message: String(error.message || "Resale payment rejected").slice(0, 300) };
      const [receipt] = await connection.query(
        `INSERT IGNORE INTO resale_webhook_receipts
         (id,provider,idempotency_key,provider_order_code,transaction_id,payload_hash,status,response_payload,processed_at)
         VALUES (?, 'PAYOS', ?, ?, ?, ?, 'REJECTED', ?, NOW())`,
        [uuidv4(), receiptKey, input.providerOrderCode, input.transactionId, payloadHash, JSON.stringify(response)]
      );
      if (receipt.affectedRows) {
        const details = {
          code: error.code,
          providerOrderCode: String(input.providerOrderCode).slice(0, 100),
          transactionId: String(input.transactionId).slice(0, 191),
          amount: Number(input.amount),
          currency: String(input.currency || "").slice(0, 10),
          paymentStatus: String(input.status || "").slice(0, 30),
        };
        await connection.query(
          `INSERT INTO operational_issues
           (id,issue_key,issue_type,severity,entity_type,entity_id,status,details)
           VALUES (UUID(), ?, 'RESALE_PAYMENT_MISMATCH', 'CRITICAL', 'RESALE_ORDER', ?, 'OPEN', ?)
           ON DUPLICATE KEY UPDATE details = VALUES(details), detected_at = NOW(), status = 'OPEN', resolved_at = NULL`,
          [`RESALE_PAYMENT_MISMATCH:${orderId}:${input.transactionId}`, orderId, JSON.stringify(details)]
        );
      }
      await connection.commit();
      return Boolean(receipt.affectedRows);
    } catch (recordingError) {
      await connection.rollback();
      throw recordingError;
    } finally {
      connection.release();
    }
  }

  async processPaymentWebhook(input) {
    const connection = await this.pool.getConnection();
    const payloadHash = input.rawBodyHash || crypto.createHash("sha256").update(JSON.stringify(input.rawPayload || {})).digest("hex");
    const receiptKey = `PAYOS:RESALE:${input.transactionId}`;
    try {
      await connection.beginTransaction();
      const receiptId = uuidv4();
      const [claim] = await connection.query(
        `INSERT IGNORE INTO resale_webhook_receipts
         (id, provider, idempotency_key, provider_order_code, transaction_id, payload_hash, status)
         VALUES (?, 'PAYOS', ?, ?, ?, ?, 'PROCESSING')`,
        [receiptId, receiptKey, input.providerOrderCode, input.transactionId, payloadHash]
      );
      if (!claim.affectedRows) {
        const [stored] = await connection.query(
          "SELECT * FROM resale_webhook_receipts WHERE idempotency_key = ? FOR UPDATE",
          [receiptKey]
        );
        if (!stored.length || stored[0].payload_hash !== payloadHash) throw createHttpError(409, "Duplicate resale transaction payload mismatch", "RESALE_WEBHOOK_CONFLICT");
        if (stored[0].status === "PROCESSED") {
          await connection.commit();
          return typeof stored[0].response_payload === "string"
            ? JSON.parse(stored[0].response_payload || "{}")
            : (stored[0].response_payload || {});
        }
      }

      const [orders] = await connection.query(
        `SELECT ro.*, rpa.id payment_attempt_id, rpa.provider_order_code, l.chain_listing_id,
                ro.expires_at > NOW() AS payment_window_open
         FROM resale_payment_attempts rpa
         JOIN resale_orders ro ON ro.id = rpa.resale_order_id
         JOIN listings l ON l.id = ro.listing_id
         WHERE rpa.provider = 'PAYOS' AND rpa.provider_order_code = ? FOR UPDATE`,
        [input.providerOrderCode]
      );
      if (!orders.length) throw createHttpError(404, "Resale payment order not found", "RESALE_PAYMENT_ORDER_NOT_FOUND");
      const order = orders[0];
      validateResalePayment(order, input);
      if (!order.chain_listing_id) throw createHttpError(409, "Marketplace listing is not confirmed on-chain", "LISTING_NOT_CONFIRMED");

      const paymentId = uuidv4();
      await connection.query(
        `INSERT INTO resale_payments
         (id,resale_order_id,payment_attempt_id,provider,transaction_id,amount,currency,status,paid_at)
         VALUES (?, ?, ?, 'PAYOS', ?, ?, ?, 'SUCCESS', NOW())`,
        [paymentId, order.id, order.payment_attempt_id, input.transactionId, input.amount, input.currency]
      );
      await this.ledgerService.postResaleEscrow(connection, {
        resaleOrderId: order.id, paymentId, amount: input.amount, currency: input.currency,
      });
      assertResaleTransition(order.status, "PAID");
      await connection.query(
        "UPDATE resale_orders SET status = 'PAID', status_version = status_version + 1, paid_at = NOW() WHERE id = ? AND status = 'PAYMENT_PENDING'",
        [order.id]
      );
      assertResaleTransition("PAID", "PENDING_CHAIN");
      await connection.query(
        "UPDATE resale_orders SET status = 'PENDING_CHAIN', status_version = status_version + 1, chain_submitted_at = NOW() WHERE id = ? AND status = 'PAID'",
        [order.id]
      );
      await connection.query(
        "UPDATE resale_payment_attempts SET status = 'PAID', provider_reference = ?, completed_at = NOW() WHERE id = ?",
        [input.transactionId, order.payment_attempt_id]
      );
      await connection.query("UPDATE listings SET status = 'PENDING_CHAIN', pending_action = 'SALE', status_version = status_version + 1 WHERE id = ?", [order.listing_id]);
      await connection.query("UPDATE rtts SET pending_owner_wallet = ?, status = 'TRANSFER_PENDING' WHERE id = ? AND status = 'LISTED'", [order.buyer_wallet, order.asset_id]);
      const transferId = uuidv4();
      await connection.query(
        `INSERT INTO transfers (id,asset_type,asset_id,from_user_id,to_user_id,transfer_type,fee_amount,tx_hash)
         VALUES (?, 'RTT', ?, ?, ?, 'MARKETPLACE_SALE', ?, NULL)`,
        [transferId, order.asset_id, order.seller_user_id, order.buyer_user_id, order.platform_fee_amount]
      );
      await connection.query(
        `INSERT INTO outbox_events (id,event_key,aggregate_type,aggregate_id,event_type,payload,status)
         VALUES (UUID(), ?, 'RESALE_ORDER', ?, 'EXECUTE_OPERATOR_SALE', ?, 'PENDING')`,
        [
          `EXECUTE_OPERATOR_SALE:${order.id}`,
          order.id,
          JSON.stringify({
            resaleOrderId: order.id, listingId: order.listing_id, chainListingId: String(order.chain_listing_id),
            rttId: order.asset_id, buyerAddress: order.buyer_wallet,
            feeAmount: Number(order.platform_fee_amount) + Number(order.organizer_royalty_amount),
          }),
        ]
      );
      const response = { resaleOrderId: order.id, paymentId, transferId, status: "PENDING_CHAIN" };
      await connection.query(
        "UPDATE resale_webhook_receipts SET status = 'PROCESSED', resale_payment_id = ?, response_payload = ?, processed_at = NOW() WHERE idempotency_key = ?",
        [paymentId, JSON.stringify(response), receiptKey]
      );
      await connection.commit();
      return response;
    } catch (error) {
      await connection.rollback();
      if (error.code === "RESALE_PAYMENT_MISMATCH" && input.transactionId && input.providerOrderCode) {
        await this.recordRejectedPaymentWebhook(input, payloadHash, error);
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async finalizeSettlement(connection, resaleOrderId) {
    const [rows] = await connection.query("SELECT * FROM resale_orders WHERE id = ? FOR UPDATE", [resaleOrderId]);
    if (!rows.length) throw new Error("Resale order not found during chain finalization");
    const order = rows[0];
    if (order.status === "SETTLED") return { idempotent: true };
    assertResaleTransition(order.status, "SETTLED");
    await this.ledgerService.postResaleSettlement(connection, {
      resaleOrderId: order.id,
      grossAmount: order.gross_amount,
      platformFeeAmount: order.platform_fee_amount,
      organizerRoyaltyAmount: order.organizer_royalty_amount,
      sellerNetAmount: order.seller_net_amount,
      currency: order.currency,
    });
    await connection.query(
      `UPDATE resale_orders SET status = 'SETTLED', payout_status = 'ELIGIBLE',
       status_version = status_version + 1, settled_at = NOW() WHERE id = ? AND status = 'PENDING_CHAIN'`,
      [order.id]
    );
    return { idempotent: false };
  }

  async markChainFailure(resaleOrderId, failureReason) {
    if (!resaleOrderId) return false;
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query("SELECT * FROM resale_orders WHERE id = ? FOR UPDATE", [resaleOrderId]);
      if (!rows.length || ["SETTLED", "REFUNDED"].includes(rows[0].status)) { await connection.commit(); return false; }
      if (rows[0].status === "PENDING_CHAIN") assertResaleTransition("PENDING_CHAIN", "COMPENSATING");
      await connection.query(
        `UPDATE resale_orders SET status = 'REFUND_PENDING', status_version = status_version + 2,
         compensating_at = COALESCE(compensating_at, NOW()), failure_code = 'CHAIN_DELIVERY_FAILED', failure_reason = ?
         WHERE id = ? AND status = 'PENDING_CHAIN'`,
        [String(failureReason || "Chain delivery failed").slice(0, 1000), resaleOrderId]
      );
      await connection.query("UPDATE listings SET status = 'COMPENSATING', status_version = status_version + 1 WHERE id = ?", [rows[0].listing_id]);
      await connection.query("UPDATE resale_payments SET status = 'REFUND_PENDING' WHERE resale_order_id = ? AND status = 'SUCCESS'", [resaleOrderId]);
      await connection.query(
        `INSERT INTO operational_issues (id,issue_key,issue_type,severity,entity_type,entity_id,status,details)
         VALUES (UUID(), ?, 'RESALE_REFUND_PENDING', 'CRITICAL', 'RESALE_ORDER', ?, 'OPEN', ?)
         ON DUPLICATE KEY UPDATE details = VALUES(details), detected_at = NOW(), status = 'OPEN'`,
        [`RESALE_REFUND_PENDING:${resaleOrderId}`, resaleOrderId, JSON.stringify({ reason: String(failureReason || "Chain delivery failed").slice(0, 500) })]
      );
      await connection.commit();
      return true;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }

  async completeRefund(adminUserId, resaleOrderId, { idempotencyKey, providerReference, reason }) {
    if (!idempotencyKey || !providerReference || !reason) throw createHttpError(400, "Refund idempotency key, provider reference and reason are required", "INVALID_REFUND");
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existing] = await connection.query("SELECT * FROM resale_refunds WHERE idempotency_key = ? FOR UPDATE", [idempotencyKey]);
      if (existing.length) {
        if (existing[0].resale_order_id !== resaleOrderId || existing[0].provider_reference !== providerReference) {
          throw createHttpError(409, "Refund idempotency key was reused with a different order or provider reference", "RESALE_REFUND_IDEMPOTENCY_CONFLICT");
        }
        await connection.commit();
        return { refundId: existing[0].id, status: existing[0].status, idempotent: true };
      }
      const [rows] = await connection.query(
        `SELECT ro.*, rp.id payment_id FROM resale_orders ro JOIN resale_payments rp ON rp.resale_order_id = ro.id
         WHERE ro.id = ? FOR UPDATE`, [resaleOrderId]
      );
      if (!rows.length) throw createHttpError(404, "Resale order or payment not found", "RESALE_ORDER_NOT_FOUND");
      const order = rows[0];
      if (order.status !== "REFUND_PENDING") throw createHttpError(409, "Resale order is not refund pending", "RESALE_NOT_REFUNDABLE");
      const refundId = uuidv4();
      await connection.query(
        `INSERT INTO resale_refunds
         (id,idempotency_key,resale_order_id,resale_payment_id,amount,currency,reason,status,requested_by,approved_by,provider_reference,approved_at,completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, NOW(), NOW())`,
        [refundId, idempotencyKey, order.id, order.payment_id, order.gross_amount, order.currency, reason, adminUserId, adminUserId, providerReference]
      );
      await this.ledgerService.postResaleRefund(connection, { resaleOrderId: order.id, refundId, amount: order.gross_amount, currency: order.currency });
      assertResaleTransition(order.status, "REFUNDED");
      await connection.query("UPDATE resale_payments SET status = 'REFUNDED' WHERE id = ?", [order.payment_id]);
      await connection.query("UPDATE resale_orders SET status = 'REFUNDED', status_version = status_version + 1, refunded_at = NOW() WHERE id = ?", [order.id]);
      await connection.query("UPDATE listings SET status = 'ACTIVE', pending_action = NULL, reserved_order_id = NULL, reserved_at = NULL, status_version = status_version + 1 WHERE id = ?", [order.listing_id]);
      await connection.query("UPDATE rtts SET status = 'LISTED', pending_owner_wallet = NULL WHERE id = ?", [order.asset_id]);
      await connection.query("UPDATE operational_issues SET status = 'RESOLVED', resolved_at = NOW() WHERE issue_key = ?", [`RESALE_REFUND_PENDING:${order.id}`]);
      await connection.query(
        `INSERT INTO audit_logs (id,actor_user_id,action,target_type,target_id,after_state)
         VALUES (UUID(), ?, 'RESALE_REFUND_COMPLETED', 'RESALE_ORDER', ?, ?)`,
        [adminUserId, order.id, JSON.stringify({ refundId, providerReference })]
      );
      await connection.commit();
      return { refundId, status: "COMPLETED", idempotent: false };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async approvePayout(adminUserId, resaleOrderId, { idempotencyKey }) {
    if (!idempotencyKey) throw createHttpError(400, "Payout idempotency key is required", "INVALID_PAYOUT");
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existing] = await connection.query("SELECT * FROM resale_payouts WHERE idempotency_key = ? OR resale_order_id = ? FOR UPDATE", [idempotencyKey, resaleOrderId]);
      if (existing.length) {
        if (existing[0].resale_order_id !== resaleOrderId) throw createHttpError(409, "Payout idempotency key was reused for another order", "RESALE_PAYOUT_IDEMPOTENCY_CONFLICT");
        await connection.commit();
        return { payoutId: existing[0].id, status: existing[0].status, idempotent: true };
      }
      const [rows] = await connection.query("SELECT * FROM resale_orders WHERE id = ? FOR UPDATE", [resaleOrderId]);
      if (!rows.length) throw createHttpError(404, "Resale order not found", "RESALE_ORDER_NOT_FOUND");
      const order = rows[0];
      assertSellerPayoutEligible(order, order.seller_net_amount);
      const payoutId = uuidv4();
      await connection.query(
        `INSERT INTO resale_payouts
         (id,idempotency_key,resale_order_id,seller_user_id,amount,currency,status,approved_by,approved_at)
         VALUES (?, ?, ?, ?, ?, ?, 'APPROVED', ?, NOW())`,
        [payoutId, idempotencyKey, order.id, order.seller_user_id, order.seller_net_amount, order.currency, adminUserId]
      );
      await connection.query("UPDATE resale_orders SET payout_status = 'APPROVED' WHERE id = ? AND payout_status = 'ELIGIBLE'", [order.id]);
      await connection.commit();
      return { payoutId, status: "APPROVED", amount: Number(order.seller_net_amount), idempotent: false };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async completePayout(adminUserId, resaleOrderId, { providerReference, paymentProof = null }) {
    if (!providerReference) throw createHttpError(400, "Payout provider reference is required", "INVALID_PAYOUT");
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        `SELECT rp.*, ro.status order_status, ro.payout_status order_payout_status
         FROM resale_payouts rp JOIN resale_orders ro ON ro.id = rp.resale_order_id
         WHERE rp.resale_order_id = ? FOR UPDATE`, [resaleOrderId]
      );
      if (!rows.length) throw createHttpError(404, "Approved resale payout not found", "RESALE_PAYOUT_NOT_FOUND");
      const payout = rows[0];
      if (payout.status === "PAID") {
        if (payout.provider_reference !== providerReference) throw createHttpError(409, "Paid payout provider reference does not match", "RESALE_PAYOUT_REFERENCE_CONFLICT");
        await connection.commit();
        return { payoutId: payout.id, status: "PAID", idempotent: true };
      }
      if (payout.order_status !== "SETTLED" || payout.status !== "APPROVED" || payout.order_payout_status !== "APPROVED") {
        throw createHttpError(409, "Resale payout is not approved", "RESALE_PAYOUT_NOT_APPROVED");
      }
      await this.ledgerService.postSellerPayout(connection, { resaleOrderId, payoutId: payout.id, amount: payout.amount, currency: payout.currency });
      await connection.query("UPDATE resale_payouts SET status = 'PAID', provider_reference = ?, payment_proof = ?, paid_at = NOW() WHERE id = ?", [providerReference, paymentProof, payout.id]);
      await connection.query("UPDATE resale_orders SET payout_status = 'PAID' WHERE id = ?", [resaleOrderId]);
      await connection.query(
        `INSERT INTO audit_logs (id,actor_user_id,action,target_type,target_id,after_state)
         VALUES (UUID(), ?, 'SELLER_PAYOUT_COMPLETED', 'RESALE_ORDER', ?, ?)`,
        [adminUserId, resaleOrderId, JSON.stringify({ payoutId: payout.id, providerReference })]
      );
      await connection.commit();
      return { payoutId: payout.id, status: "PAID", idempotent: false };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  async expireReservations(limit = 100) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        `SELECT * FROM resale_orders WHERE status = 'PAYMENT_PENDING' AND expires_at <= NOW()
         ORDER BY expires_at LIMIT ? FOR UPDATE SKIP LOCKED`, [Math.max(1, Math.min(Number(limit) || 100, 500))]
      );
      for (const order of rows) {
        assertResaleTransition(order.status, "EXPIRED");
        await connection.query("UPDATE resale_orders SET status = 'EXPIRED', status_version = status_version + 1 WHERE id = ? AND status = 'PAYMENT_PENDING'", [order.id]);
        await connection.query("UPDATE resale_payment_attempts SET status = 'EXPIRED', completed_at = NOW() WHERE resale_order_id = ? AND status IN ('CREATED','PENDING')", [order.id]);
        await connection.query("UPDATE listings SET status = 'ACTIVE', pending_action = NULL, reserved_order_id = NULL, reserved_at = NULL, status_version = status_version + 1 WHERE id = ? AND reserved_order_id = ?", [order.listing_id, order.id]);
      }
      await connection.commit();
      return { expired: rows.length };
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
}

const resaleSettlementService = new ResaleSettlementService();
module.exports = resaleSettlementService;
module.exports.ResaleSettlementService = ResaleSettlementService;
module.exports.publicOrder = publicOrder;
