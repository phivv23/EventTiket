const pool = require("../config/database");
const { blockchainQueue } = require("../queue/blockchainQueue.client");
const logger = require("../utils/logger");

class OutboxPollerService {
  constructor() {
    this.intervalId = null;
    this.isPolling = false;
  }

  start(intervalMs = 15000) {
    if (this.intervalId) return;
    logger.info(`[OutboxPoller] Starting Outbox background poller (interval: ${intervalMs}ms)`);
    this.intervalId = setInterval(() => this.pollAndDispatch(), intervalMs);
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      logger.info("[OutboxPoller] Stopped Outbox poller");
    }
  }

  async pollAndDispatch() {
    if (this.isPolling) return;
    this.isPolling = true;

    try {
      const connection = await pool.getConnection();
      let events;
      try {
        await connection.beginTransaction();
        await connection.query(
          `UPDATE outbox_events SET status = 'PENDING', processing_started_at = NULL
           WHERE status = 'PROCESSING' AND processing_started_at < DATE_SUB(NOW(), INTERVAL ? SECOND)`,
          [Math.max(30, Math.floor(Number(process.env.OUTBOX_PROCESSING_LEASE_MS || 120000) / 1000))]
        );
        [events] = await connection.query(
          `SELECT * FROM outbox_events WHERE status = 'PENDING' AND retry_count < 5
           AND (next_retry_at IS NULL OR next_retry_at <= NOW()) ORDER BY created_at ASC LIMIT 20 FOR UPDATE SKIP LOCKED`
        );
        if (events.length) await connection.query(
          `UPDATE outbox_events SET status = 'PROCESSING', processing_started_at = NOW(), retry_count = retry_count + 1
           WHERE id IN (?)`, [events.map((evt) => evt.id)]
        );
        await connection.commit();
      } catch (err) {
        await connection.rollback();
        throw err;
      } finally {
        connection.release();
      }

      if (events.length === 0) {
        this.isPolling = false;
        return;
      }

      logger.info(`[OutboxPoller] Found ${events.length} pending outbox events to dispatch`);

      for (const evt of events) {
        try {
          const payload = typeof evt.payload === "string" ? JSON.parse(evt.payload) : evt.payload;

          // Add to BullMQ
          await blockchainQueue.add(evt.event_type, {
            type: evt.event_type,
            payload,
          }, { jobId: evt.id });

          logger.info(`[OutboxPoller] Dispatched event #${evt.id} (${evt.event_type}) to BullMQ`);
        } catch (err) {
          logger.error(`[OutboxPoller] Error dispatching event #${evt.id}: ${err.message}`);
          await pool.query(
            "UPDATE outbox_events SET status = 'PENDING', last_error = ?, next_retry_at = DATE_ADD(NOW(), INTERVAL 1 MINUTE), processing_started_at = NULL, updated_at = NOW() WHERE id = ?",
            [err.message.slice(0, 2000), evt.id]
          );
        }
      }
    } catch (err) {
      logger.error(`[OutboxPoller] Poller database query failed: ${err.message}`);
    } finally {
      this.isPolling = false;
    }
  }
}

module.exports = new OutboxPollerService();
