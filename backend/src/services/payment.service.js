const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");
const emailService = require("./email.service");
const { validatePaymentAgainstOrder } = require("./paymentValidation");
require("dotenv").config();

class PaymentService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.emailService = options.emailService || emailService;
  }

  /**
   * Generate VietQR dynamic banking info for an order
   */
  async generateVietQRPayload(orderId, userId) {
    const [orders] = await this.pool.query(
      `SELECT o.*, e.name as event_name, e.organizer_id, u.email as user_email
       FROM orders o
       JOIN events e ON o.event_id = e.id
       JOIN users u ON o.user_id = u.id
       WHERE o.id = ? AND o.user_id = ?`,
      [orderId, userId]
    );

    if (orders.length === 0) throw new Error("Order not found or unauthorized");
    const order = orders[0];

    // Check if the event organizer configured custom bank settings
    let bankId = process.env.VIETQR_BANK_ID || "MB";
    let accountNo = process.env.VIETQR_ACCOUNT_NO || "0934567890";
    let accountName = process.env.VIETQR_ACCOUNT_NAME || "BAN TO CHUC VIETTICKET";

    if (order.organizer_id) {
      const [settings] = await this.pool.query(
        "SELECT * FROM organizer_settings WHERE user_id = ?",
        [order.organizer_id]
      );
      if (settings.length > 0) {
        bankId = settings[0].bank_id;
        accountNo = settings[0].account_number;
        accountName = settings[0].account_holder_name;
      }
    }

    const amount = Number(order.final_amount);
    const transferMemo = `VTK ${order.order_code}`;

    // Standard VietQR QuickLink format
    const qrImageUrl = `https://api.vietqr.io/image/${bankId}-${accountNo}-compact2.jpg?amount=${amount}&addInfo=${encodeURIComponent(transferMemo)}&accountName=${encodeURIComponent(accountName)}`;

    return {
      orderId: order.id,
      orderCode: order.order_code,
      eventName: order.event_name,
      amount,
      currency: "VND",
      bankInfo: {
        bankId,
        bankName: bankId === "MB" ? "Ngân Hàng TMCP Quân Đội (MB Bank)" : `Ngân Hàng (${bankId})`,
        accountNo,
        accountName,
        transferMemo,
      },
      qrImageUrl,
      expiresAt: order.expires_at,
    };
  }

  /**
   * Generate VNPay Sandbox/Production Payment URL with HMAC-SHA512
   */
  async generateVNPayPaymentUrl(orderId, userId, clientIp = "127.0.0.1") {
    const [orders] = await this.pool.query(
      `SELECT o.*, e.name as event_name FROM orders o JOIN events e ON o.event_id = e.id WHERE o.id = ? AND o.user_id = ?`,
      [orderId, userId]
    );
    if (orders.length === 0) throw new Error("Order not found");
    const order = orders[0];

    const tmnCode = process.env.VNPAY_TMN_CODE || "VIETTCK1";
    const secretKey = process.env.VNPAY_HASH_SECRET || "VIETTICKET_VNPAY_SECRET_KEY_2026";
    const vnpUrl = process.env.VNPAY_URL || "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
    const returnUrl = process.env.VNPAY_RETURN_URL || "http://localhost:3000/payment-result";

    const date = new Date();
    const createDate = date.toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);

    const vnpParams = {
      vnp_Version: "2.1.0",
      vnp_Command: "pay",
      vnp_TmnCode: tmnCode,
      vnp_Locale: "vn",
      vnp_CurrCode: "VND",
      vnp_TxnRef: order.order_code,
      vnp_OrderInfo: `Thanh toan ve ${order.event_name} - ${order.order_code}`,
      vnp_OrderType: "other",
      vnp_Amount: Math.floor(Number(order.final_amount) * 100), // VNPay requires amount * 100
      vnp_ReturnUrl: returnUrl,
      vnp_IpAddr: clientIp,
      vnp_CreateDate: createDate,
    };

    // Sort parameters alphabetically
    const sortedParams = {};
    Object.keys(vnpParams)
      .sort()
      .forEach((key) => {
        sortedParams[key] = vnpParams[key];
      });

    const signData = Object.entries(sortedParams)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join("&");

    const hmac = crypto.createHmac("sha512", secretKey);
    const signed = hmac.update(Buffer.from(signData, "utf-8")).digest("hex");
    sortedParams["vnp_SecureHash"] = signed;

    const paymentUrl = `${vnpUrl}?${Object.entries(sortedParams)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join("&")}`;

    return {
      orderId: order.id,
      orderCode: order.order_code,
      paymentUrl,
      vnpParams: sortedParams,
    };
  }

  /**
   * Process incoming Webhook / IPN from Payment Gateway
   */
  async processPaymentWebhook({
    orderCode,
    transactionId,
    amount,
    currency = "VND",
    status = "PAID",
    paymentMethod = "PAYOS",
    rawPayload,
    rawBodyHash,
    providerOrderCode,
  }) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();

      const [orders] = await connection.query(
        `SELECT o.*, u.email as user_email, u.id as user_id, e.name as event_name, w.address as wallet_address
         FROM orders o
         JOIN users u ON o.user_id = u.id
         LEFT JOIN wallets w ON u.id = w.user_id
         JOIN events e ON o.event_id = e.id
         WHERE o.order_code = ? FOR UPDATE`,
        [orderCode]
      );

      if (orders.length === 0) {
        throw new Error(`Order with code ${orderCode} not found`);
      }
      const order = orders[0];
      if (!order.wallet_address) throw new Error("Order owner wallet is unavailable");

      validatePaymentAgainstOrder(order, { orderCode, transactionId, amount, currency, status });

      const idempotencyKey = `${paymentMethod}:${transactionId}`;
      const payloadHash = rawBodyHash || crypto.createHash("sha256").update(JSON.stringify(rawPayload || {})).digest("hex");
      await connection.query(
        `INSERT IGNORE INTO webhook_receipts
         (id, provider, idempotency_key, provider_order_code, transaction_id, payload_hash, status)
         VALUES (UUID(), 'PAYOS', ?, ?, ?, ?, 'PROCESSING')`,
        [idempotencyKey, String(providerOrderCode || order.payos_order_code || order.order_code), transactionId, payloadHash]
      );
      const [receipts] = await connection.query(
        "SELECT status, payload_hash, response_payload FROM webhook_receipts WHERE idempotency_key = ? FOR UPDATE",
        [idempotencyKey]
      );
      if (!receipts.length) throw new Error("Webhook receipt could not be claimed");
      const receipt = receipts[0];
      if (receipt.payload_hash !== payloadHash) throw new Error("Webhook payload does not match the original receipt");
      if (receipt.status === "PROCESSED") {
        await connection.commit();
        return typeof receipt.response_payload === "string" ? JSON.parse(receipt.response_payload) : receipt.response_payload;
      }

      if (order.status === "PAID") {
        const response = { success: true, idempotent: true, orderId: order.id, orderCode: order.order_code, status: "PAID" };
        await connection.query(
          "UPDATE webhook_receipts SET status = 'PROCESSED', response_payload = ?, processed_at = NOW() WHERE idempotency_key = ?",
          [JSON.stringify(response), idempotencyKey]
        );
        await connection.commit();
        return response;
      }

      // 1. Update Order Status
      await connection.query("UPDATE orders SET status = 'PAID' WHERE id = ?", [order.id]);

      // 2. Insert Payment Record
      const paymentId = "pay-" + uuidv4().slice(0, 8);
      await connection.query(
        `INSERT INTO payments (id, order_id, payment_method, transaction_id, amount, currency, status, raw_response)
         VALUES (?, ?, ?, ?, ?, 'VND', 'SUCCESS', ?)`,
        [paymentId, order.id, paymentMethod, transactionId, Number(amount), JSON.stringify({ payloadHash })]
      );

      // 3. Find created RTBs or Order Items and trigger Blockchain Minting
      const [rtbs] = await connection.query("SELECT * FROM rtbs WHERE order_id = ?", [order.id]);
      let rtbId = null;

      for (const rtb of rtbs) {
        rtbId = rtb.id;
        // Transactional Outbox event (Outbox poller will dispatch to BullMQ)
        await connection.query(
          `INSERT INTO outbox_events (id, aggregate_type, aggregate_id, event_type, payload, status)
           VALUES (UUID(), 'RTB', ?, 'MINT_RTB', ?, 'PENDING')`,
          [
            rtb.id,
            JSON.stringify({
              rtbId: rtb.id,
              toAddress: order.wallet_address,
              eventId: order.event_id,
              categoryId: rtb.category_id,
              originalPrice: rtb.original_price,
              expiresAt: rtb.expires_at,
            }),
          ]
        );
      }

      const response = {
        success: true,
        orderId: order.id,
        orderCode: order.order_code,
        status: "PAID",
        paymentId,
        rtbId,
      };
      await connection.query(
        "UPDATE payment_attempts SET status = 'PAID', provider_reference = ? WHERE provider = 'PAYOS' AND provider_order_code = ?",
        [transactionId, String(providerOrderCode || order.payos_order_code)]
      );
      await connection.query(
        `UPDATE webhook_receipts SET status = 'PROCESSED', payment_id = ?, response_payload = ?, processed_at = NOW()
         WHERE idempotency_key = ?`,
        [paymentId, JSON.stringify(response), idempotencyKey]
      );
      await connection.commit();

      // 4. Send Confirmation Email asynchronously
      this.emailService.sendOrderConfirmationEmail(order.user_email, {
        orderCode: order.order_code,
        eventName: order.event_name,
        totalAmount: order.final_amount,
        rtbId: rtbId || "RTB-PENDING",
      }).catch((e) => console.error("[PaymentService] Email dispatch err:", e.message));

      return response;
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }
}

const paymentService = new PaymentService();

module.exports = paymentService;
module.exports.PaymentService = PaymentService;
