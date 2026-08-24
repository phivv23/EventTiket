const organizerService = require("../services/organizer.service");
const reconciliationService = require("../services/reconciliation.service");

class OrganizerController {
  async getOperationalIssues(req, res, next) {
    try {
      const data = await reconciliationService.listIssues({
        status: req.query.status || "OPEN",
        limit: req.query.limit,
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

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

  async updateEventStatus(req, res, next) {
    try {
      const { salesStatus } = req.body;
      const data = await organizerService.updateEventSalesStatus(req.user.userId, req.params.eventId, salesStatus);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async exportAttendeesCSV(req, res, next) {
    try {
      const { eventId } = req.params;
      const result = await organizerService.getEventAttendeesCSV(req.user.userId, eventId);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
      res.send(result.csvContent);
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new OrganizerController();
