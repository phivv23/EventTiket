const express = require("express");
const router = express.Router();
const eventController = require("../controllers/event.controller");
const validate = require("../middlewares/validate");
const { lockSeatSchema, unlockSeatSchema } = require("../validators/schemas");

const { authenticate, authorize } = require("../middlewares/auth.middleware");

router.get("/", eventController.getAllEvents);
router.get("/:id", eventController.getEventById);
router.post("/:id/seats/lock", authenticate, validate({ body: lockSeatSchema }), eventController.lockSeat);
router.post("/:id/seats/unlock", authenticate, validate({ body: unlockSeatSchema }), eventController.unlockSeat);
router.post("/", authenticate, authorize("ORGANIZER", "ADMIN"), eventController.createEvent);

module.exports = router;
