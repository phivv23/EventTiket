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
      if (!req.query.gateId || !req.query.deviceId) return res.status(400).json({ success: false, message: "gateId and deviceId are required" });
      const data = await checkinService.getEventOfflineCatalog(req.user.userId, req.params.eventId, req.query.gateId, req.query.deviceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getPublicKey(req, res) {
    const { getPublicKeyInfo } = require("../qr/qr.generator");
    res.json({ success: true, data: getPublicKeyInfo() });
  }

  async syncOffline(req, res, next) {
    try {
      const { scans, deviceId, catalogRevision } = req.body;
      const data = await checkinService.syncOfflineCheckins(req.user.userId, { scans, deviceId, catalogRevision });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new CheckinController();
