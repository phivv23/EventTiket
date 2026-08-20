const express = require("express");

function createPaymentRouter({ secureMode, paymentController, authenticate }) {
  const router = express.Router();
  const providerDisabled = (_req, res) => res.status(403).json({
    success: false,
    code: "PROVIDER_DISABLED",
    message: "Only PayOS is enabled in this environment",
  });

  router.get("/:orderId/status", authenticate, paymentController.getOrderStatus);
  router.get("/:orderId/payos", authenticate, paymentController.createPayOSLink);
  router.post("/payos-webhook", paymentController.handlePayOSWebhook);

  if (secureMode) {
    router.get("/:orderId/vietqr", providerDisabled);
    router.get("/:orderId/vnpay", providerDisabled);
    router.post("/webhook", providerDisabled);
    router.get("/vnpay-ipn", providerDisabled);
  } else {
    router.get("/:orderId/vietqr", authenticate, paymentController.getVietQR);
    router.get("/:orderId/vnpay", authenticate, paymentController.getVNPayUrl);
    router.post("/webhook", paymentController.handleWebhook);
    router.get("/vnpay-ipn", paymentController.handleVNPayIPN);
  }

  return router;
}

module.exports = { createPaymentRouter };
