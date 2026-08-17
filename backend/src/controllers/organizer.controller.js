const organizerService = require("../services/organizer.service");

class OrganizerController {
  async getAnalytics(req, res, next) {
    try {
      const data = await organizerService.getDashboardAnalytics(req.user.userId, req.user.role);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async createEvent(req, res, next) {
    try {
      const result = await organizerService.createEvent(req.user.userId, req.body);
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async getBankSettings(req, res, next) {
    try {
      const data = await organizerService.getBankSettings(req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async updateBankSettings(req, res, next) {
    try {
      const data = await organizerService.updateBankSettings(req.user.userId, req.body);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new OrganizerController();
