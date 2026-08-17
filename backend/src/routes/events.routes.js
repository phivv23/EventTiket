const express = require("express");
const router = express.Router();
const eventController = require("../controllers/event.controller");

const { authenticate, authorize } = require("../middlewares/auth.middleware");

router.get("/", eventController.getAllEvents);
router.get("/:id", eventController.getEventById);
router.post("/:id/seats/lock", authenticate, eventController.lockSeat);
router.post("/:id/seats/unlock", authenticate, eventController.unlockSeat);
router.post("/", authenticate, authorize("ORGANIZER", "ADMIN"), eventController.createEvent);

module.exports = router;
