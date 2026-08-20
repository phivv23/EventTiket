const express = require("express");
const router = express.Router();
const marketplaceController = require("../controllers/marketplace.controller");
const { authenticate } = require("../middlewares/auth.middleware");
const validate = require("../middlewares/validate");
const { listAssetSchema } = require("../validators/schemas");

router.get("/listings", marketplaceController.getListings);
router.get("/my-listings", authenticate, marketplaceController.getMyListings);
router.post("/list", authenticate, validate({ body: listAssetSchema }), marketplaceController.listAsset);
router.post("/listings/:id/buy", authenticate, marketplaceController.buyListing);
router.post("/listings/:id/cancel", authenticate, marketplaceController.cancelListing);

module.exports = router;
