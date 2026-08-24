const pool = require("../config/database");
const logger = require("../utils/logger");
const { v4: uuidv4 } = require("uuid");

class OrderCleanupService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.redis = options.redis || null;
    this.logger = options.logger || logger;
    this.intervalId = null;
    this.isRunning = false;
  }

  start(intervalMs = 60000) {
    if (this.intervalId) return;
    this.logger.info(`[OrderCleanup] Starting Order Expiration background worker (interval: ${intervalMs}ms)`);
    this.intervalId = setInterval(() => this.cleanupExpiredOrders(), intervalMs);
    // Run once on startup
    this.cleanupExpiredOrders();
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      this.logger.info("[OrderCleanup] Stopped Order Expiration worker");
    }
  }

  async cleanupExpiredOrders() {
    if (this.isRunning) return { expired: 0, skipped: true };
    this.isRunning = true;

    let connection;
    const redisKeysToRelease = [];
    try {
      connection = await this.pool.getConnection();
      await connection.beginTransaction();

      // Row locks serialize cleanup workers; the conditional update is the idempotent claim.
      const [expiredOrders] = await connection.query(
        `SELECT id, order_code, event_id, status_version FROM orders
         WHERE status = 'PENDING_PAYMENT' AND expires_at < NOW() AND inventory_released_at IS NULL
         ORDER BY expires_at ASC LIMIT 100 FOR UPDATE SKIP LOCKED`
      );

      if (expiredOrders.length === 0) {
        await connection.commit();
        return { expired: 0 };
      }

      this.logger.info(`[OrderCleanup] Found ${expiredOrders.length} expired orders to expire`);
      let releasedOrders = 0;

      for (const ord of expiredOrders) {
        const [claim] = await connection.query(
          `UPDATE orders SET status = 'EXPIRED', inventory_released_at = NOW(), cancelled_at = NOW(),
           status_version = status_version + 1
           WHERE id = ? AND status = 'PENDING_PAYMENT' AND status_version = ? AND inventory_released_at IS NULL`,
          [ord.id, Number(ord.status_version || 0)]
        );
        if (Number(claim.affectedRows) !== 1) continue;

        const [items] = await connection.query(
          "SELECT category_id, quantity, seat_id FROM order_items WHERE order_id = ?",
          [ord.id]
        );

        for (const item of items) {
          await connection.query(
            "UPDATE ticket_categories SET available_inventory = available_inventory + ? WHERE id = ?",
            [item.quantity, item.category_id]
          );
          if (item.seat_id) {
            await connection.query("UPDATE seats SET status = 'AVAILABLE' WHERE id = ? AND status = 'LOCKED'", [item.seat_id]);
            redisKeysToRelease.push(`seat:${ord.event_id}:${item.seat_id}`);
          }
        }

        await connection.query(
          "UPDATE rtbs SET status = 'EXPIRED' WHERE order_id = ? AND status = 'DRAFT'",
          [ord.id]
        );
        await connection.query(
          "UPDATE payment_attempts SET status = 'EXPIRED', completed_at = NOW() WHERE order_id = ? AND status IN ('CREATED','PENDING')",
          [ord.id]
        );
        await connection.query(
          `INSERT INTO order_status_history (id, order_id, from_status, to_status, reason)
           VALUES (?, ?, 'PENDING_PAYMENT', 'EXPIRED', 'CHECKOUT_EXPIRED')`,
          [uuidv4(), ord.id]
        );

        releasedOrders += 1;
        this.logger.info(`[OrderCleanup] Expired order ${ord.order_code} and restored its reservation.`);
      }

      await connection.commit();
      if (redisKeysToRelease.length) {
        const redisClient = this.redis || require("../config/redis");
        for (const key of redisKeysToRelease) await redisClient.del(key);
      }
      return { expired: releasedOrders };
    } catch (err) {
      if (connection) await connection.rollback();
      this.logger.error(`[OrderCleanup] Error cleaning expired orders: ${err.message}`);
      throw err;
    } finally {
      if (connection) connection.release();
      this.isRunning = false;
    }
  }
}

module.exports = new OrderCleanupService();
module.exports.OrderCleanupService = OrderCleanupService;
