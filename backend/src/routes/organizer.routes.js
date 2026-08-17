const express = require("express");
const router = express.Router();
const organizerController = require("../controllers/organizer.controller");
const { authenticate, authorize } = require("../middlewares/auth.middleware");

// Analytics
router.get("/analytics", authenticate, authorize("ORGANIZER", "ADMIN"), organizerController.getAnalytics);

// Create Real Event
router.post("/events", authenticate, authorize("ORGANIZER", "ADMIN"), organizerController.createEvent);

// Bank Settings for VietQR payouts
router.get("/bank-settings", authenticate, authorize("ORGANIZER", "ADMIN"), organizerController.getBankSettings);
router.post("/bank-settings", authenticate, authorize("ORGANIZER", "ADMIN"), organizerController.updateBankSettings);

module.exports = router;
