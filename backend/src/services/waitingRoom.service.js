const redis = require("../config/redis");
const { v4: uuidv4 } = require("uuid");
const logger = require("../utils/logger");

const DEFAULT_DISCHARGE_RATE_PER_MINUTE = 60; // 60 users admitted per minute in high traffic
const PASS_TTL_SECONDS = 600; // 10 minutes to finish buying tickets

class WaitingRoomService {
  /**
   * Join Virtual Waiting Queue for a high-demand event
   */
  async joinQueue(eventId, userId) {
    const queueKey = `waiting_room:queue:${eventId}`;
    const passKey = `waiting_room:pass:${eventId}:${userId}`;

    // Check if user already has an active access pass
    const existingPass = await redis.get(passKey);
    if (existingPass) {
      const ttl = await redis.ttl(passKey);
      return {
        status: "ALLOWED",
        accessPass: existingPass,
        expiresIn: ttl > 0 ? ttl : PASS_TTL_SECONDS,
      };
    }

    const now = Date.now();
    // Add user to Redis sorted set (score = timestamp)
    await redis.zadd(queueKey, now, userId);

    // Get position
    const rank = await redis.zrank(queueKey, userId);
    const position = (rank !== null ? rank : 0) + 1;
    const totalWaiting = await redis.zcard(queueKey);
    const estimatedWaitSeconds = Math.max(5, Math.ceil((position / DEFAULT_DISCHARGE_RATE_PER_MINUTE) * 60));

    logger.info(`[WaitingRoom] User ${userId} joined queue for event ${eventId} at position #${position}/${totalWaiting}`);

    // If queue is empty or very small, auto-admit immediately
    if (position <= 10) {
      return await this.admitUser(eventId, userId);
    }

    return {
      status: "WAITING",
      eventId,
      userId,
      position,
      totalWaiting,
      estimatedWaitSeconds,
    };
  }

  /**
   * Get real-time queue position or access pass status
   */
  async getQueueStatus(eventId, userId) {
    const queueKey = `waiting_room:queue:${eventId}`;
    const passKey = `waiting_room:pass:${eventId}:${userId}`;

    // Check active pass
    const existingPass = await redis.get(passKey);
    if (existingPass) {
      const ttl = await redis.ttl(passKey);
      return {
        status: "ALLOWED",
        accessPass: existingPass,
        expiresIn: ttl > 0 ? ttl : PASS_TTL_SECONDS,
      };
    }

    const rank = await redis.zrank(queueKey, userId);
    if (rank === null) {
      // User not in queue, auto-join
      return await this.joinQueue(eventId, userId);
    }

    const position = rank + 1;
    const totalWaiting = await redis.zcard(queueKey);
    const estimatedWaitSeconds = Math.max(3, Math.ceil((position / DEFAULT_DISCHARGE_RATE_PER_MINUTE) * 60));

    if (position <= 5) {
      return await this.admitUser(eventId, userId);
    }

    return {
      status: "WAITING",
      eventId,
      userId,
      position,
      totalWaiting,
      estimatedWaitSeconds,
    };
  }

  /**
   * Admit user and grant access pass
   */
  async admitUser(eventId, userId) {
    const queueKey = `waiting_room:queue:${eventId}`;
    const passKey = `waiting_room:pass:${eventId}:${userId}`;
    const accessPass = "pass-" + uuidv4().slice(0, 12);

    // Remove from waiting queue
    await redis.zrem(queueKey, userId);

    // Save pass with TTL
    await redis.set(passKey, accessPass, "EX", PASS_TTL_SECONDS);

    logger.info(`[WaitingRoom] Admitted user ${userId} to event ${eventId} with pass ${accessPass}`);

    return {
      status: "ALLOWED",
      eventId,
      userId,
      accessPass,
      expiresIn: PASS_TTL_SECONDS,
    };
  }

  /**
   * Admin / Worker manually discharges a batch of users
   */
  async dischargeBatch(eventId, batchSize = 50) {
    const queueKey = `waiting_room:queue:${eventId}`;
    const topUsers = await redis.zrange(queueKey, 0, batchSize - 1);

    const results = [];
    for (const userId of topUsers) {
      const passData = await this.admitUser(eventId, userId);
      results.push(passData);
    }

    return {
      eventId,
      admittedCount: results.length,
      remainingInQueue: await redis.zcard(queueKey),
    };
  }
}

module.exports = new WaitingRoomService();
