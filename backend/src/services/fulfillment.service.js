const pool = require("../config/database");
const lifecycleService = require("./orderLifecycle.service");

class FulfillmentService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.lifecycleService = options.lifecycleService || lifecycleService;
  }

  async finalizeOrderForRTB(rtbId) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [orders] = await connection.query(
        `SELECT o.* FROM orders o JOIN rtbs r ON r.order_id = o.id
         WHERE r.id = ? FOR UPDATE`,
        [rtbId]
      );
      if (!orders.length) throw new Error("Parent order for RTB was not found");
      const order = orders[0];
      if (order.status === "FULFILLED") {
        await connection.commit();
        return { orderId: order.id, status: "FULFILLED", idempotent: true };
      }
      if (order.status !== "FULFILLING") {
        await connection.commit();
        return { orderId: order.id, status: order.status, idempotent: true };
      }

      const [pendingRows] = await connection.query(
        "SELECT COUNT(*) AS pending_count FROM rtbs WHERE order_id = ? AND status <> 'MINTED'",
        [order.id]
      );
      if (Number(pendingRows[0]?.pending_count || 0) > 0) {
        await connection.commit();
        return { orderId: order.id, status: "FULFILLING" };
      }

      const fulfilled = await this.lifecycleService.transition(connection, order, "FULFILLED", {
        reason: "ALL_RTB_CONFIRMED",
      });
      await connection.query(
        `UPDATE seats SET status = 'SOLD' WHERE id IN
         (SELECT seat_id FROM order_items WHERE order_id = ? AND seat_id IS NOT NULL)
         AND status = 'LOCKED'`,
        [order.id]
      );
      await connection.commit();
      return { orderId: order.id, status: fulfilled.status };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = new FulfillmentService();
module.exports.FulfillmentService = FulfillmentService;
