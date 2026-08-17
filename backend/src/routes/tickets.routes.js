const express = require("express");
const router = express.Router();
const ticketController = require("../controllers/ticket.controller");
const { authenticate } = require("../middlewares/auth.middleware");

router.post("/purchase-rtb", authenticate, ticketController.purchaseRTB);
router.post("/rtb/:id/convert", authenticate, ticketController.convertRTB);
router.post("/rtt/:id/assign", authenticate, ticketController.assignAttendee);
router.post("/rtt/:id/transfer", authenticate, ticketController.transferRTT);
router.get("/my-tickets", authenticate, ticketController.getMyTickets);
router.get("/:id/dynamic-qr", authenticate, ticketController.getDynamicQR);

module.exports = router;
