const { PayOS } = require("@payos/node");
const crypto = require("node:crypto");
const pool = require("../config/database");
const logger = require("../utils/logger");
const { validateRuntimeConfig } = require("../config/runtime");
const { decryptSecret } = require("../security/secretEncryption");
const paymentService = require("./payment.service");
const resaleSettlementService = require("./resale-settlement.service");
const { normalizePayOSWebhookData } = require("./payosWebhookValidation");
const { createHttpError } = require("../utils/httpError");
const launchPolicy = require("../release/launchPolicy");

class PayOSService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.paymentService = options.paymentService || paymentService;
    this.resaleSettlementService = options.resaleSettlementService || resaleSettlementService;
    this.PayOS = options.PayOS || PayOS;
  }

  async createResalePaymentLink(resaleOrderId, userId, baseUrl = "http://localhost:3000") {
    const [orders] = await this.pool.query(
      `SELECT ro.*, e.name event_name, e.organizer_id, ro.expires_at > NOW() AS payment_window_open
       FROM resale_orders ro JOIN events e ON e.id = ro.event_id
       WHERE ro.id = ? AND ro.buyer_user_id = ?`,
      [resaleOrderId, userId]
    );
    if (!orders.length) throw createHttpError(404, "Resale order not found or unauthorized", "RESALE_ORDER_NOT_FOUND");
    const order = orders[0];
    launchPolicy.assertResale(order.event_id);
    if (order.status !== "PAYMENT_PENDING") throw createHttpError(409, "Resale order is not payable", "RESALE_NOT_PAYABLE");
    if (Number(order.payment_window_open) !== 1) throw createHttpError(409, "Resale payment window has expired", "RESALE_PAYMENT_EXPIRED");

    const numericMatch = String(order.order_code).replace(/\D/g, "");
    const orderCodeInt = Number(numericMatch);
    if (!Number.isSafeInteger(orderCodeInt) || orderCodeInt <= 0) throw new Error("Resale order code is not PayOS-compatible");
    const amount = Number(order.gross_amount);
    const description = `RESALE ${order.order_code}`.slice(0, 25);
    const returnUrl = process.env.PAYOS_RETURN_URL || `${baseUrl}/marketplace?resaleOrderId=${order.id}&status=success`;
    const cancelUrl = process.env.PAYOS_CANCEL_URL || `${baseUrl}/marketplace?resaleOrderId=${order.id}&status=cancelled`;

    await this.pool.query(
      `INSERT INTO resale_payment_attempts
       (id,resale_order_id,provider,provider_order_code,amount,currency,status,expires_at)
       VALUES (UUID(), ?, 'PAYOS', ?, ?, 'VND', 'CREATED', ?)
       ON DUPLICATE KEY UPDATE amount = VALUES(amount), expires_at = VALUES(expires_at), updated_at = NOW()`,
      [order.id, String(orderCodeInt), amount, order.expires_at]
    );

    // M5 pilot deliberately uses the single platform PayOS sandbox account. Per-organizer
    // credentials cannot be selected securely before a webhook signature is verified.
    const { client, isLive } = await this.getPayOSClient();
    if (isLive && client && client.paymentRequests) {
      let timeoutId;
      try {
        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error("PayOS API timeout after 3.5s")), 3500);
        });
        const paymentLinkRes = await Promise.race([
          client.paymentRequests.create({
            orderCode: orderCodeInt,
            amount,
            description,
            items: [{ name: `Resale - ${order.event_name}`.slice(0, 50), quantity: 1, price: amount }],
            returnUrl,
            cancelUrl,
          }),
          timeoutPromise,
        ]);
        await this.pool.query(
          `UPDATE resale_payment_attempts SET status = 'PENDING', provider_reference = ?, checkout_url = ?
           WHERE provider = 'PAYOS' AND provider_order_code = ?`,
          [String(paymentLinkRes.paymentLinkId || ""), paymentLinkRes.checkoutUrl || null, String(orderCodeInt)]
        );
        return {
          success: true, mode: "LIVE", resaleOrderId: order.id, orderCode: order.order_code,
          payosOrderCode: orderCodeInt, amount, checkoutUrl: paymentLinkRes.checkoutUrl,
          qrCode: paymentLinkRes.qrCode, paymentLinkId: paymentLinkRes.paymentLinkId,
          status: paymentLinkRes.status,
        };
      } catch (error) {
        await this.pool.query(
          `UPDATE resale_payment_attempts SET status = 'FAILED', last_error = ?, completed_at = NOW()
           WHERE provider = 'PAYOS' AND provider_order_code = ?`,
          [error.message.slice(0, 1000), String(orderCodeInt)]
        );
        if (!validateRuntimeConfig(process.env).allowMocks) throw createHttpError(503, "PayOS is temporarily unavailable", "PAYOS_UNAVAILABLE");
      } finally { if (timeoutId) clearTimeout(timeoutId); }
    }
    if (!validateRuntimeConfig(process.env).allowMocks) throw createHttpError(503, "PayOS credentials are not configured", "PAYOS_UNAVAILABLE");

    const checkoutUrl = `https://pay.payos.vn/web/demo_${orderCodeInt}`;
    await this.pool.query(
      `UPDATE resale_payment_attempts SET status = 'PENDING', provider_reference = ?, checkout_url = ?
       WHERE provider = 'PAYOS' AND provider_order_code = ?`,
      [`payos-sim-${orderCodeInt}`, checkoutUrl, String(orderCodeInt)]
    );
    return {
      success: true, mode: "DEVELOPMENT_MOCK", resaleOrderId: order.id, orderCode: order.order_code,
      payosOrderCode: orderCodeInt, amount, checkoutUrl, paymentLinkId: `payos-sim-${orderCodeInt}`, status: "PENDING",
    };
  }

  /**
   * Get PayOS Instance for System or Specific Organizer
   */
  async getPayOSClient(organizerUserId = null) {
    let clientId = process.env.PAYOS_CLIENT_ID;
    let apiKey = process.env.PAYOS_API_KEY;
    let checksumKey = process.env.PAYOS_CHECKSUM_KEY;

    if (organizerUserId) {
      const [settings] = await this.pool.query(
        "SELECT payos_client_id, payos_api_key, payos_checksum_key FROM organizer_settings WHERE user_id = ?",
        [organizerUserId]
      );
      if (settings.length > 0 && settings[0].payos_client_id && settings[0].payos_api_key && settings[0].payos_checksum_key) {
        clientId = decryptSecret(settings[0].payos_client_id, "payment");
        apiKey = decryptSecret(settings[0].payos_api_key, "payment");
        checksumKey = decryptSecret(settings[0].payos_checksum_key, "payment");
      }
    }

    const isLive = Boolean(clientId && apiKey && checksumKey);
    let client = null;

    if (isLive) {
      try {
        client = new this.PayOS({ clientId, apiKey, checksumKey });
      } catch (e) {
        logger.warn(`[PayOSService] Initialization warning: ${e.message}`);
      }
    }

    return { client, isLive };
  }

  /**
   * Create PayOS Payment Link for an Order
   */
  async createPaymentLink(orderId, userId, baseUrl = "http://localhost:3000") {
    const [orders] = await this.pool.query(
      `SELECT o.*, o.expires_at > NOW() AS payment_window_open,
       e.name as event_name, e.organizer_id, u.email as user_email, u.full_name as user_name
       FROM orders o
       JOIN events e ON o.event_id = e.id
       JOIN users u ON o.user_id = u.id
       WHERE o.id = ? AND o.user_id = ?`,
      [orderId, userId]
    );

    if (orders.length === 0) throw new Error("Order not found or unauthorized");
    const order = orders[0];
    if (order.status !== "PENDING_PAYMENT") {
      throw createHttpError(409, "Order is not payable", "ORDER_NOT_PAYABLE");
    }
    const paymentWindowExpired = order.payment_window_open !== undefined
      ? Number(order.payment_window_open) !== 1
      : order.expires_at && new Date(order.expires_at).getTime() <= Date.now();
    if (paymentWindowExpired) {
      throw createHttpError(409, "Order payment window has expired", "ORDER_EXPIRED");
    }

    // Convert order_code (e.g. VTK-711710) to Integer for PayOS
    const numericMatch = String(order.order_code).replace(/\D/g, "");
    const orderCodeInt = Number(numericMatch.slice(-15));
    if (!Number.isSafeInteger(orderCodeInt) || orderCodeInt <= 0) throw new Error("Order code is not PayOS-compatible");
    await this.pool.query("UPDATE orders SET payos_order_code = ? WHERE id = ? AND payos_order_code IS NULL", [String(orderCodeInt), order.id]);
    const amount = Number(order.final_amount);
    const description = `VTK ${order.order_code}`.slice(0, 25);
    const returnUrl = process.env.PAYOS_RETURN_URL || `${baseUrl}/my-tickets?status=success&orderCode=${order.order_code}`;
    const cancelUrl = process.env.PAYOS_CANCEL_URL || `${baseUrl}/events/${order.event_id}?status=cancelled&orderCode=${order.order_code}`;

    const [items] = await this.pool.query(
      `SELECT oi.*, tc.name as category_name
       FROM order_items oi
       JOIN ticket_categories tc ON oi.category_id = tc.id
       WHERE oi.order_id = ?`,
      [orderId]
    );

    const payosItems = items.map((it) => ({
      name: `${it.category_name} - ${order.event_name}`.slice(0, 50),
      quantity: Number(it.quantity || 1),
      price: Number(it.unit_price || amount),
    }));

    const { client, isLive } = await this.getPayOSClient(order.organizer_id);
    await this.pool.query(
      `INSERT INTO payment_attempts (id, order_id, provider, provider_order_code, amount, currency, status, expires_at)
       VALUES (UUID(), ?, 'PAYOS', ?, ?, 'VND', 'CREATED', ?)
       ON DUPLICATE KEY UPDATE amount = VALUES(amount), expires_at = VALUES(expires_at), updated_at = NOW()`,
      [order.id, String(orderCodeInt), amount, order.expires_at]
    );

    if (isLive && client && client.paymentRequests) {
      let timeoutId;
      try {
        const paymentData = {
          orderCode: orderCodeInt,
          amount,
          description,
          items: payosItems.length > 0 ? payosItems : [{ name: order.event_name.slice(0, 50), quantity: 1, price: amount }],
          returnUrl,
          cancelUrl,
        };

        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error("PayOS API timeout after 3.5s")), 3500);
        });

        const paymentLinkRes = await Promise.race([
          client.paymentRequests.create(paymentData),
          timeoutPromise,
        ]);

        logger.info(`[PayOSService] Live payment link created for order ${order.order_code} (Link ID: ${paymentLinkRes.paymentLinkId})`);
        await this.pool.query(
          `UPDATE payment_attempts SET status = 'PENDING', provider_reference = ?, checkout_url = ?
           WHERE provider = 'PAYOS' AND provider_order_code = ?`,
          [String(paymentLinkRes.paymentLinkId || ""), paymentLinkRes.checkoutUrl || null, String(orderCodeInt)]
        );

        return {
          success: true,
          mode: "LIVE",
          orderId: order.id,
          orderCode: order.order_code,
          payosOrderCode: orderCodeInt,
          amount,
          checkoutUrl: paymentLinkRes.checkoutUrl,
          qrCode: paymentLinkRes.qrCode,
          accountNumber: paymentLinkRes.accountNumber,
          accountName: paymentLinkRes.accountName,
          bin: paymentLinkRes.bin,
          paymentLinkId: paymentLinkRes.paymentLinkId,
          status: paymentLinkRes.status,
        };
      } catch (err) {
        logger.warn(`[PayOSService] PayOS API call failed: ${err.message}`);
        await this.pool.query(
          `UPDATE payment_attempts SET status = 'FAILED', last_error = ?, completed_at = NOW()
           WHERE provider = 'PAYOS' AND provider_order_code = ?`,
          [err.message.slice(0, 1000), String(orderCodeInt)]
        );
        if (!validateRuntimeConfig(process.env).allowMocks) throw new Error("PayOS is temporarily unavailable");
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    }

    if (!validateRuntimeConfig(process.env).allowMocks) throw new Error("PayOS credentials are not configured");

    // Developer / Mock fallback if live API keys not set or API unreachable
    const defaultBankId = "MB";
    const defaultAccountNo = "0934567890";
    const defaultAccountName = "BAN TO CHUC VIETTICKET";
    const mockQrUrl = `https://api.vietqr.io/image/${defaultBankId}-${defaultAccountNo}-compact2.jpg?amount=${amount}&addInfo=${encodeURIComponent(description)}&accountName=${encodeURIComponent(defaultAccountName)}`;
    const mockCheckoutUrl = `https://pay.payos.vn/web/demo_${orderCodeInt}`;

    logger.info(`[PayOSService] Running in standard VietQR/PayOS mode for order ${order.order_code}`);
    await this.pool.query(
      `UPDATE payment_attempts SET status = 'PENDING', provider_reference = ?, checkout_url = ?
       WHERE provider = 'PAYOS' AND provider_order_code = ?`,
      [`payos-sim-${orderCodeInt}`, mockCheckoutUrl, String(orderCodeInt)]
    );

    return {
      success: true,
      mode: "STANDALONE_VIETQR",
      orderId: order.id,
      orderCode: order.order_code,
      payosOrderCode: orderCodeInt,
      amount,
      checkoutUrl: mockCheckoutUrl,
      qrCode: mockQrUrl,
      accountNumber: defaultAccountNo,
      accountName: defaultAccountName,
      bin: "970422",
      paymentLinkId: `payos-sim-${orderCodeInt}`,
      status: "PENDING",
    };
  }

  /**
   * Verify and process PayOS Webhook Data
   */
  async processPayOSWebhook(webhookPayload, rawBody) {
    const runtime = validateRuntimeConfig(process.env);
    if (runtime.secureMode && (!Buffer.isBuffer(rawBody) || rawBody.length === 0)) {
      throw createHttpError(400, "PayOS webhook raw body is required", "INVALID_PAYOS_WEBHOOK");
    }
    const { client, isLive } = await this.getPayOSClient();

    let verifiedData = null;

    if (isLive && client && client.webhooks && webhookPayload?.data) {
      try {
        verifiedData = await client.webhooks.verify(webhookPayload);
        logger.info(`[PayOSService] Verified genuine PayOS webhook for orderCode: ${verifiedData?.orderCode || verifiedData?.data?.orderCode}`);
      } catch (err) {
        logger.error(`[PayOSService] Webhook signature verification FAILED: ${err.message}. Rejecting payload.`);
        throw createHttpError(400, "PayOS webhook signature verification failed", "INVALID_PAYOS_SIGNATURE");
      }
    } else if (isLive) {
      // If live mode but missing webhook verifier or data, reject
      logger.error("[PayOSService] Live mode but webhook payload is missing required data for verification.");
      throw createHttpError(400, "PayOS webhook payload missing verification data", "INVALID_PAYOS_WEBHOOK");
    }

    const data = verifiedData?.data || verifiedData || webhookPayload?.data || webhookPayload;
    const normalized = normalizePayOSWebhookData(data);
    const rawBodyHash = crypto.createHash("sha256")
      .update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(JSON.stringify(webhookPayload || {})))
      .digest("hex");

    const [orders] = await this.pool.query("SELECT * FROM orders WHERE payos_order_code = ?", [normalized.providerOrderCode]);

    if (orders.length === 0) {
      const [resaleAttempts] = await this.pool.query(
        "SELECT resale_order_id FROM resale_payment_attempts WHERE provider = 'PAYOS' AND provider_order_code = ?",
        [normalized.providerOrderCode]
      );
      if (!resaleAttempts.length) {
        throw createHttpError(404, `Order with PayOS code ${normalized.providerOrderCode} not found`, "PAYMENT_ORDER_NOT_FOUND");
      }
      return this.resaleSettlementService.processPaymentWebhook({
        transactionId: normalized.transactionId,
        amount: normalized.amount,
        currency: normalized.currency,
        status: normalized.status,
        rawPayload: webhookPayload,
        rawBodyHash,
        providerOrderCode: normalized.providerOrderCode,
      });
    }

    const order = orders[0];

    return this.paymentService.processPaymentWebhook({
      orderCode: order.order_code,
      transactionId: normalized.transactionId,
      amount: normalized.amount,
      currency: normalized.currency,
      status: normalized.status,
      paymentMethod: "PAYOS",
      rawPayload: webhookPayload,
      rawBodyHash,
      providerOrderCode: normalized.providerOrderCode,
    });
  }

  /**
   * Get PayOS Payment Link Information
   */
  async getPaymentLinkInformation(orderCodeInt, organizerUserId = null) {
    const { client, isLive } = await this.getPayOSClient(organizerUserId);
    if (isLive && client && client.paymentRequests) {
      try {
        return await client.paymentRequests.get(orderCodeInt);
      } catch (err) {
        logger.warn(`[PayOSService] Error fetching PayOS status: ${err.message}`);
      }
    }
    return {
      orderCode: orderCodeInt,
      status: "PENDING",
      mode: "STANDALONE_VIETQR",
    };
  }
}

const payosService = new PayOSService();

module.exports = payosService;
module.exports.PayOSService = PayOSService;
