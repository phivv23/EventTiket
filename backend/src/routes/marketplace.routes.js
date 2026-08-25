const express = require("express");
const router = express.Router();
const marketplaceController = require("../controllers/marketplace.controller");
const { authenticate, authorize: requireRole } = require("../middlewares/auth.middleware");
const validate = require("../middlewares/validate");
const { listAssetSchema, completeResaleRefundSchema, completeResalePayoutSchema } = require("../validators/schemas");

router.get("/listings", marketplaceController.getListings);
router.get("/my-listings", authenticate, marketplaceController.getMyListings);
router.get("/resale-operations", authenticate, requireRole("ADMIN"), marketplaceController.getResaleOperations);
router.get("/resale-orders/my", authenticate, marketplaceController.getMyResaleOrders);
router.get("/resale-orders/:id", authenticate, marketplaceController.getResaleOrder);
router.post("/resale-orders/:id/payos", authenticate, marketplaceController.createResalePayOSLink);
router.post("/resale-orders/:id/refunds", authenticate, requireRole("ADMIN"), validate({ body: completeResaleRefundSchema }), marketplaceController.completeResaleRefund);
router.post("/resale-orders/:id/payouts", authenticate, requireRole("ADMIN"), marketplaceController.approveResalePayout);
router.post("/resale-orders/:id/payouts/complete", authenticate, requireRole("ADMIN"), validate({ body: completeResalePayoutSchema }), marketplaceController.completeResalePayout);
router.post("/list", authenticate, validate({ body: listAssetSchema }), marketplaceController.listAsset);
router.post("/listings/:id/buy", authenticate, marketplaceController.buyListing);
router.post("/listings/:id/cancel", authenticate, marketplaceController.cancelListing);

module.exports = router;
