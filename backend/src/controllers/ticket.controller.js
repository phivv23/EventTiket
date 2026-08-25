const ticketService = require("../services/ticket.service");

class TicketController {
  async purchaseRTB(req, res, next) {
    try {
      const { eventId, categoryId, quantity, paymentMethod, seatId, lockToken, accessPass } = req.body;
      const data = await ticketService.purchaseRTB(req.user.userId, {
        eventId,
        categoryId,
        quantity: parseInt(quantity || 1, 10),
        paymentMethod,
        seatId,
        lockToken,
        accessPass,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async convertRTB(req, res, next) {
    try {
      const data = await ticketService.convertRTBToRTT(req.user.userId, req.params.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async assignAttendee(req, res, next) {
    try {
      const { attendeeName, attendeeIdCard } = req.body;
      const data = await ticketService.assignAttendee(req.user.userId, req.params.id, {
        attendeeName,
        attendeeIdCard,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getMyTickets(req, res, next) {
    try {
      const data = await ticketService.getMyTickets(req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async transferRTT(req, res, next) {
    try {
      const { recipientEmail, recipientAddress } = req.body;
      const data = await ticketService.transferRTT(req.user.userId, req.params.id, {
        recipientEmail,
        recipientAddress,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getDynamicQR(req, res, next) {
    try {
      const data = await ticketService.getTicketDynamicQR(req.user.userId, req.params.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new TicketController();
