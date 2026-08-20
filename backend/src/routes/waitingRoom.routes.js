const express = require("express");
const router = express.Router();
const waitingRoomController = require("../controllers/waitingRoom.controller");
const { authenticate, authorize } = require("../middlewares/auth.middleware");
const validate = require("../middlewares/validate");
const { dischargeBatchSchema } = require("../validators/schemas");

// Customer join and check status
router.post("/:eventId/join", authenticate, waitingRoomController.join);
router.get("/:eventId/status", authenticate, waitingRoomController.getStatus);

// Admin / Organizer manual batch discharge
router.post("/:eventId/discharge", authenticate, authorize("ADMIN", "ORGANIZER"), validate({ body: dischargeBatchSchema }), waitingRoomController.dischargeBatch);

module.exports = router;
