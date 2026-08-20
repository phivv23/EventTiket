const express = require("express");
const router = express.Router();
const paymentController = require("../controllers/payment.controller");
const { authenticate } = require("../middlewares/auth.middleware");

// Authenticated user generates payment QR, VNPay, or PayOS link
router.get("/:orderId/status", authenticate, paymentController.getOrderStatus);
router.get("/:orderId/vietqr", authenticate, paymentController.getVietQR);
router.get("/:orderId/vnpay", authenticate, paymentController.getVNPayUrl);
router.get("/:orderId/payos", authenticate, paymentController.createPayOSLink);
// router.get("/payos-info/:orderCode", paymentController.getPayOSInfo);

// Public Webhooks / IPN from payment gateways
router.post("/webhook", paymentController.handleWebhook);
router.post("/payos-webhook", paymentController.handlePayOSWebhook);
router.get("/vnpay-ipn", paymentController.handleVNPayIPN);

module.exports = router;
