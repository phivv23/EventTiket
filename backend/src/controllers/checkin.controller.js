const checkinService = require("../services/checkin.service");

class CheckinController {
  async verifyQR(req, res, next) {
    try {
      const { qrPayload, gateId } = req.body;
      const data = await checkinService.scanAndVerify(req.user.userId, { qrPayload, gateId });
      res.json({ success: data.success, data });
    } catch (err) {
      next(err);
    }
  }

  async getRecentCheckins(req, res, next) {
    try {
      const data = await checkinService.getRecentCheckins();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getStats(req, res, next) {
    try {
      const data = await checkinService.getCheckinStats();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getOfflineCatalog(req, res, next) {
    try {
      const data = await checkinService.getEventOfflineCatalog(req.params.eventId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async syncOffline(req, res, next) {
    try {
      const { scans } = req.body;
      const data = await checkinService.syncOfflineCheckins(req.user.userId, { scans });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new CheckinController();
