const express = require("express");
const router = express.Router();
const organizerController = require("../controllers/organizer.controller");
const { authenticate, authorize } = require("../middlewares/auth.middleware");
const validate = require("../middlewares/validate");
const { createEventSchema, updateBankSettingsSchema, updateEventStatusSchema } = require("../validators/schemas");

router.get("/operations/issues", authenticate, authorize("ADMIN"), organizerController.getOperationalIssues);

// Analytics
router.get("/analytics", authenticate, authorize("ORGANIZER", "ADMIN"), organizerController.getAnalytics);

// Create Real Event
router.post("/events", authenticate, authorize("ORGANIZER", "ADMIN"), validate({ body: createEventSchema }), organizerController.createEvent);

// Bank Settings for VietQR payouts
router.get("/bank-settings", authenticate, authorize("ORGANIZER", "ADMIN"), organizerController.getBankSettings);
router.post("/bank-settings", authenticate, authorize("ORGANIZER", "ADMIN"), validate({ body: updateBankSettingsSchema }), organizerController.updateBankSettings);

// Event Management
router.patch("/events/:eventId/status", authenticate, authorize("ORGANIZER", "ADMIN"), validate({ body: updateEventStatusSchema }), organizerController.updateEventStatus);
router.get("/events/:eventId/attendees-csv", authenticate, authorize("ORGANIZER", "ADMIN"), organizerController.exportAttendeesCSV);

module.exports = router;
