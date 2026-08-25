const redis = require("../config/redis");
const pool = require("../config/database");
const crypto = require("node:crypto");
const { v4: uuidv4 } = require("uuid");
const logger = require("../utils/logger");
const { createHttpError } = require("../utils/httpError");

const DEFAULT_DISCHARGE_RATE_PER_MINUTE = 60; // 60 users admitted per minute in high traffic
const PASS_TTL_SECONDS = 600; // 10 minutes to finish buying tickets

class WaitingRoomService {
  constructor(options = {}) {
    this.redis = options.redis || redis;
    this.pool = options.pool || pool;
    this.logger = options.logger || logger;
  }

  async assertAccessPass(eventId, userId, accessPass) {
    const storedPass = await this.redis.get(`waiting_room:pass:${eventId}:${userId}`);
    const expected = Buffer.from(String(storedPass || ""));
    const received = Buffer.from(String(accessPass || ""));
    if (!storedPass || expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
      throw createHttpError(403, "Waiting room admission is required", "WAITING_ROOM_REQUIRED");
    }
    return true;
  }

  async assertDischargeAccess(eventId, actor) {
    if (actor?.role === "ADMIN") return true;
    const [events] = await this.pool.query("SELECT organizer_id FROM events WHERE id = ? LIMIT 1", [eventId]);
    if (!events.length || actor?.role !== "ORGANIZER" || events[0].organizer_id !== actor.userId) {
      throw createHttpError(403, "Unauthorized event discharge", "EVENT_ACCESS_DENIED");
    }
    return true;
  }

  /**
   * Join Virtual Waiting Queue for a high-demand event
   */
  async joinQueue(eventId, userId) {
    const queueKey = `waiting_room:queue:${eventId}`;
    const passKey = `waiting_room:pass:${eventId}:${userId}`;

    // Check if user already has an active access pass
    const existingPass = await this.redis.get(passKey);
    if (existingPass) {
      const ttl = await this.redis.ttl(passKey);
      return {
        status: "ALLOWED",
        accessPass: existingPass,
        expiresIn: ttl > 0 ? ttl : PASS_TTL_SECONDS,
      };
    }

    const now = Date.now();
    // Add user to Redis sorted set (score = timestamp)
    await this.redis.zadd(queueKey, now, userId);

    // Get position
    const rank = await this.redis.zrank(queueKey, userId);
    const position = (rank !== null ? rank : 0) + 1;
    const totalWaiting = await this.redis.zcard(queueKey);
    const estimatedWaitSeconds = Math.max(5, Math.ceil((position / DEFAULT_DISCHARGE_RATE_PER_MINUTE) * 60));

    this.logger.info("waiting_room_joined", { userId, eventId, position, totalWaiting });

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
    const existingPass = await this.redis.get(passKey);
    if (existingPass) {
      const ttl = await this.redis.ttl(passKey);
      return {
        status: "ALLOWED",
        accessPass: existingPass,
        expiresIn: ttl > 0 ? ttl : PASS_TTL_SECONDS,
      };
    }

    const rank = await this.redis.zrank(queueKey, userId);
    if (rank === null) {
      // User not in queue, auto-join
      return await this.joinQueue(eventId, userId);
    }

    const position = rank + 1;
    const totalWaiting = await this.redis.zcard(queueKey);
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
    const accessPass = "pass-" + uuidv4();

    // Remove from waiting queue
    await this.redis.zrem(queueKey, userId);

    // Save pass with TTL
    await this.redis.set(passKey, accessPass, "EX", PASS_TTL_SECONDS);

    this.logger.info("waiting_room_admitted", { userId, eventId, expiresIn: PASS_TTL_SECONDS });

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
  async dischargeBatch(eventId, batchSize = 50, actor) {
    await this.assertDischargeAccess(eventId, actor);
    const queueKey = `waiting_room:queue:${eventId}`;
    const topUsers = await this.redis.zrange(queueKey, 0, batchSize - 1);

    const results = [];
    for (const userId of topUsers) {
      const passData = await this.admitUser(eventId, userId);
      results.push(passData);
    }

    return {
      eventId,
      admittedCount: results.length,
      remainingInQueue: await this.redis.zcard(queueKey),
    };
  }
}

module.exports = new WaitingRoomService();
module.exports.WaitingRoomService = WaitingRoomService;
