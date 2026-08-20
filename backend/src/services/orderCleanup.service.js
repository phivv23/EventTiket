const pool = require("../config/database");
const logger = require("../utils/logger");

class OrderCleanupService {
  constructor() {
    this.intervalId = null;
    this.isRunning = false;
  }

  start(intervalMs = 60000) {
    if (this.intervalId) return;
    logger.info(`[OrderCleanup] Starting Order Expiration background worker (interval: ${intervalMs}ms)`);
    this.intervalId = setInterval(() => this.cleanupExpiredOrders(), intervalMs);
    // Run once on startup
    this.cleanupExpiredOrders();
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      logger.info("[OrderCleanup] Stopped Order Expiration worker");
    }
  }

  async cleanupExpiredOrders() {
    if (this.isRunning) return;
    this.isRunning = true;

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      // Find expired pending orders
      const [expiredOrders] = await connection.query(
        `SELECT id, order_code FROM orders
         WHERE status = 'PENDING' AND expires_at < NOW()
         FOR UPDATE`
      );

      if (expiredOrders.length === 0) {
        await connection.commit();
        this.isRunning = false;
        return;
      }

      logger.info(`[OrderCleanup] Found ${expiredOrders.length} expired orders to cancel`);

      for (const ord of expiredOrders) {
        // Mark order as CANCELLED / EXPIRED
        await connection.query("UPDATE orders SET status = 'CANCELLED' WHERE id = ?", [ord.id]);

        // Get items to restore inventory
        const [items] = await connection.query(
          "SELECT category_id, quantity FROM order_items WHERE order_id = ?",
          [ord.id]
        );

        for (const item of items) {
          await connection.query(
            "UPDATE ticket_categories SET available_inventory = available_inventory + ? WHERE id = ?",
            [item.quantity, item.category_id]
          );
        }

        // Cancel associated DRAFT RTBs
        await connection.query(
          "UPDATE rtbs SET status = 'EXPIRED' WHERE order_id = ? AND status = 'DRAFT'",
          [ord.id]
        );

        logger.info(`[OrderCleanup] Cancelled expired order ${ord.order_code} and restored inventory.`);
      }

      await connection.commit();
    } catch (err) {
      await connection.rollback();
      logger.error(`[OrderCleanup] Error cleaning expired orders: ${err.message}`);
    } finally {
      connection.release();
      this.isRunning = false;
    }
  }
}

module.exports = new OrderCleanupService();
