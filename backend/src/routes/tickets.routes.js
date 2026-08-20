const express = require("express");
const router = express.Router();
const ticketController = require("../controllers/ticket.controller");
const { authenticate } = require("../middlewares/auth.middleware");
const validate = require("../middlewares/validate");
const { purchaseRTBSchema, assignAttendeeSchema, transferRTTSchema } = require("../validators/schemas");

router.post("/purchase-rtb", authenticate, validate({ body: purchaseRTBSchema }), ticketController.purchaseRTB);
router.post("/rtb/:id/convert", authenticate, ticketController.convertRTB);
router.post("/rtt/:id/assign", authenticate, validate({ body: assignAttendeeSchema }), ticketController.assignAttendee);
router.post("/rtt/:id/transfer", authenticate, validate({ body: transferRTTSchema }), ticketController.transferRTT);
router.get("/my-tickets", authenticate, ticketController.getMyTickets);
router.get("/:id/dynamic-qr", authenticate, ticketController.getDynamicQR);

module.exports = router;
