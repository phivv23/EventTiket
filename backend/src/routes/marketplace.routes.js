const express = require("express");
const router = express.Router();
const marketplaceController = require("../controllers/marketplace.controller");
const { authenticate } = require("../middlewares/auth.middleware");

router.get("/listings", marketplaceController.getListings);
router.get("/my-listings", authenticate, marketplaceController.getMyListings);
router.post("/list", authenticate, marketplaceController.listAsset);
router.post("/listings/:id/buy", authenticate, marketplaceController.buyListing);
router.post("/listings/:id/cancel", authenticate, marketplaceController.cancelListing);

module.exports = router;
