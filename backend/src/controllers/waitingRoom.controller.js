const waitingRoomService = require("../services/waitingRoom.service");

class WaitingRoomController {
  async join(req, res, next) {
    try {
      const data = await waitingRoomService.joinQueue(req.params.eventId, req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getStatus(req, res, next) {
    try {
      const data = await waitingRoomService.getQueueStatus(req.params.eventId, req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async dischargeBatch(req, res, next) {
    try {
      const { batchSize } = req.body;
      const data = await waitingRoomService.dischargeBatch(req.params.eventId, batchSize, req.user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new WaitingRoomController();
