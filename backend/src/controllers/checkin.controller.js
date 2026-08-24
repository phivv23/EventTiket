const checkinService = require("../services/checkin.service");

class CheckinController {
  async verifyQR(req, res, next) {
    try {
      const { qrPayload, gateId, deviceId, scanId } = req.body;
      const data = await checkinService.scanAndVerify(req.user.userId, { qrPayload, gateId, deviceId, scanId, correlationId: req.requestId });
      res.json({ success: data.success, data });
    } catch (err) {
      next(err);
    }
  }

  async getRecentCheckins(req, res, next) {
    try {
      const data = await checkinService.getRecentCheckins(req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getStats(req, res, next) {
    try {
      const data = await checkinService.getCheckinStats(req.user.userId);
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
      const { scans, deviceId, catalog } = req.body;
      const data = await checkinService.syncOfflineCheckins(req.user.userId, { scans, deviceId, catalog, correlationId: req.requestId });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async provisionDevice(req, res, next) {
    try {
      const data = await checkinService.provisionDevice(req.user.userId, { ...req.body, correlationId: req.requestId, ipAddress: req.ip });
      res.status(201).json({ success: true, data });
    } catch (err) { next(err); }
  }

  async revokeDevice(req, res, next) {
    try {
      const data = await checkinService.revokeDevice(req.user.userId, req.params.deviceId, { correlationId: req.requestId, ipAddress: req.ip });
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }

  async getAssignments(req, res, next) {
    try {
      const data = await checkinService.getAssignments(req.user.userId);
      res.json({ success: true, data });
    } catch (err) { next(err); }
  }
}

module.exports = new CheckinController();
