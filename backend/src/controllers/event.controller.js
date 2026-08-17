const eventService = require("../services/event.service");

class EventController {
  async getAllEvents(req, res, next) {
    try {
      const events = await eventService.getAllEvents();
      res.json({ success: true, data: events });
    } catch (err) {
      next(err);
    }
  }

  async getEventById(req, res, next) {
    try {
      const event = await eventService.getEventById(req.params.id);
      res.json({ success: true, data: event });
    } catch (err) {
      next(err);
    }
  }

  async lockSeat(req, res, next) {
    try {
      const { seatId } = req.body;
      const data = await eventService.lockSeat(req.params.id, seatId, req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async unlockSeat(req, res, next) {
    try {
      const { seatId, lockToken } = req.body;
      const data = await eventService.unlockSeat(req.params.id, seatId, lockToken);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async createEvent(req, res, next) {
    try {
      const data = await eventService.createEvent(req.user.userId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new EventController();
