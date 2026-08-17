const express = require("express");
const router = express.Router();
const checkinController = require("../controllers/checkin.controller");
const { authenticate, authorize } = require("../middlewares/auth.middleware");

router.post("/verify", authenticate, authorize("STAFF", "ADMIN", "ORGANIZER"), checkinController.verifyQR);
router.get("/recent", authenticate, authorize("STAFF", "ADMIN", "ORGANIZER"), checkinController.getRecentCheckins);
router.get("/stats", authenticate, authorize("STAFF", "ADMIN", "ORGANIZER"), checkinController.getStats);
router.get("/events/:eventId/offline-catalog", authenticate, authorize("STAFF", "ADMIN", "ORGANIZER"), checkinController.getOfflineCatalog);
router.post("/sync-offline", authenticate, authorize("STAFF", "ADMIN", "ORGANIZER"), checkinController.syncOffline);

module.exports = router;
