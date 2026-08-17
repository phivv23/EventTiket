const paymentService = require("../services/payment.service");
const payosService = require("../services/payos.service");

class PaymentController {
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

  /**
   * Create PayOS Payment Link
   */
  async createPayOSLink(req, res, next) {
    try {
      const baseUrl = req.headers.origin || `http://${req.headers.host || "localhost:3000"}`;
      const data = await payosService.createPaymentLink(req.params.orderId, req.user.userId, baseUrl);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PayOS Webhook Callback
   */
  async handlePayOSWebhook(req, res, next) {
    try {
      const data = await payosService.processPayOSWebhook(req.body);
      res.json({ success: true, code: "00", message: "Success", data });
    } catch (err) {
      res.status(400).json({ success: false, code: "99", message: err.message });
    }
  }

  /**
   * Get PayOS Link Status
   */
  async getPayOSInfo(req, res, next) {
    try {
      const data = await payosService.getPaymentLinkInformation(Number(req.params.orderCode));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async handleWebhook(req, res, next) {
    try {
      const { orderCode, transactionId, amount, paymentMethod, signature } = req.body;
      const data = await paymentService.processPaymentWebhook({
        orderCode,
        transactionId,
        amount,
        paymentMethod,
        signature,
        rawPayload: req.body,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async handleVNPayIPN(req, res, next) {
    try {
      const vnpParams = req.query;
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
}

module.exports = new PaymentController();
