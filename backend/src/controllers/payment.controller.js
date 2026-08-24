const paymentService = require("../services/payment.service");
const payosService = require("../services/payos.service");
const { verifyVNPaySignature, verifyWebhookHMAC } = require("../utils/webhookVerifier");
const logger = require("../utils/logger");
const refundService = require("../services/refund.service");
require("dotenv").config();

class PaymentController {
  async requestRefund(req, res, next) {
    try {
      const data = await refundService.requestRefund({
        orderId: req.params.orderId,
        amount: req.body.amount,
        reason: req.body.reason,
        requestedBy: req.user.userId,
        requesterRole: req.user.role,
        idempotencyKey: req.get("idempotency-key"),
      });
      res.status(data.idempotent ? 200 : 201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async completeRefund(req, res, next) {
    try {
      const data = await refundService.completeRefund({
        refundId: req.params.refundId,
        approverId: req.user.userId,
        providerReference: req.body.providerReference,
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getVietQR(req, res, next) {
    try {
      const data = await paymentService.generateVietQRPayload(req.params.orderId, req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getVNPayUrl(req, res, next) {
    try {
      const clientIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "127.0.0.1";
      const data = await paymentService.generateVNPayPaymentUrl(req.params.orderId, req.user.userId, clientIp);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async createPayOSLink(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get("host")}`;
      const data = await payosService.createPaymentLink(req.params.orderId, req.user.userId, baseUrl);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async handlePayOSWebhook(req, res, next) {
    try {
      const data = await payosService.processPayOSWebhook(req.body, req.rawBody);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Generic payment webhook handler (VietQR / custom gateways).
   * Verifies HMAC-SHA256 signature before processing.
   */
  async handleWebhook(req, res, next) {
    try {
      const { orderCode, transactionId, amount, currency, status, paymentMethod } = req.body;
      const signature = req.get("x-webhook-signature");

      // C1: Verify webhook signature if a signing secret is configured
      const webhookSecret = process.env.WEBHOOK_SIGNING_SECRET;
      if (!webhookSecret) {
        return res.status(503).json({ success: false, message: "Webhook verification is not configured" });
      } else {
        // Build the canonical string to verify (same fields the sender signs)
        const rawBodyString = req.rawBody ? req.rawBody.toString("utf8") : "";

        const isValid = verifyWebhookHMAC(rawBodyString, signature, webhookSecret);
        if (!isValid) {
          logger.warn(`[PaymentController] Invalid webhook signature for orderCode: ${orderCode}`);
          return res.status(400).json({ success: false, message: "Invalid webhook signature" });
        }
      }

      const data = await paymentService.processPaymentWebhook({
        orderCode,
        transactionId,
        amount,
        currency,
        status,
        paymentMethod,
        signature,
        rawPayload: req.body,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  /**
   * VNPay IPN handler.
   * Verifies HMAC-SHA512 signature before processing.
   */
  async handleVNPayIPN(req, res, next) {
    try {
      const vnpParams = req.query;

      // C1: Verify VNPay secure hash
      const vnpaySecret = process.env.VNPAY_HASH_SECRET;
      if (vnpaySecret) {
        const isValid = verifyVNPaySignature(vnpParams);
        if (!isValid) {
          logger.warn(`[PaymentController] Invalid VNPay IPN signature for TxnRef: ${vnpParams["vnp_TxnRef"]}`);
          return res.json({ RspCode: "97", Message: "Invalid Signature" });
        }
      }

      const orderCode = vnpParams["vnp_TxnRef"];
      const responseCode = vnpParams["vnp_ResponseCode"];
      const transactionId = vnpParams["vnp_TransactionNo"];
      const amount = Number(vnpParams["vnp_Amount"] || 0) / 100;

      if (responseCode === "00") {
        // Success
        await paymentService.processPaymentWebhook({
          orderCode,
          transactionId,
          amount,
          currency: "VND",
          status: "PAID",
          paymentMethod: "VNPAY",
          rawPayload: vnpParams,
        });
        res.json({ RspCode: "00", Message: "Confirm Success" });
      } else {
        res.json({ RspCode: "01", Message: "Payment Failed" });
      }
    } catch (err) {
      res.status(500).json({ RspCode: "99", Message: err.message });
    }
  }

  async getOrderStatus(req, res, next) {
    try {
      const pool = require("../config/database");
      const [orders] = await pool.query(
        `SELECT id, order_code, status, final_amount, created_at, expires_at,
         paid_at, fulfilling_at, fulfilled_at, cancelled_at, failure_code
         FROM orders WHERE id = ? AND user_id = ?`,
        [req.params.orderId, req.user.userId]
      );
      if (orders.length === 0) {
        return res.status(404).json({ success: false, message: "Order not found" });
      }
      res.json({ success: true, data: orders[0] });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new PaymentController();
