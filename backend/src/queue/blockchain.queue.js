const { Queue, Worker } = require("bullmq");
const redis = require("../config/redis");
const redisConfig = redis.redisConfig || {
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379", 10),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
};
const blockchainRelayer = require("../blockchain/relayer");
const pool = require("../config/database");
const fulfillmentService = require("../services/fulfillment.service");

const BLOCKCHAIN_QUEUE_NAME = "blockchain-queue";

const blockchainQueue = new Queue(BLOCKCHAIN_QUEUE_NAME, {
  connection: redisConfig,
  defaultJobOptions: {
    attempts: 5,
    backoff: {
      type: "exponential",
      delay: 2000,
    },
    removeOnComplete: 100,
    removeOnFail: 500,
  },
});

/**
 * Worker to process on-chain operations asynchronously
 */
function createBlockchainWorker() {
  return new Worker(
  BLOCKCHAIN_QUEUE_NAME,
  async (job) => {
    const { type, payload } = job.data;
    const [outboxRows] = await pool.query("SELECT status FROM outbox_events WHERE id = ?", [job.id]);
    if (!outboxRows.length || outboxRows[0].status === "PROCESSED") return { idempotent: true };
    console.log(`[BullMQ Worker] Processing job ${job.id} of type: ${type}`);

    if (type === "MINT_RTB") {
      const { rtbId, toAddress, eventId, categoryId, originalPrice, expiresAt } = payload;
      const result = await blockchainRelayer.mintRTBOnChain(toAddress, eventId, categoryId, originalPrice, expiresAt);

      // Update MySQL RTB status
      await pool.query(
        "UPDATE rtbs SET status = 'MINTED', token_id = ?, mint_tx_hash = ? WHERE id = ?",
        [result.tokenId, result.txHash, rtbId]
      );

      // Record blockchain transaction
      await pool.query(
        "INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, status, confirmed_at) VALUES (UUID(), ?, 'MINT_RTB', 'RTB', ?, 'CONFIRMED', NOW())",
        [result.txHash, rtbId]
      );

      // Mark outbox event as PROCESSED
      await pool.query("UPDATE outbox_events SET status = 'PROCESSED', updated_at = NOW() WHERE aggregate_id = ? AND event_type = 'MINT_RTB'", [rtbId]);
      await fulfillmentService.finalizeOrderForRTB(rtbId);
      console.log(`[BullMQ Worker] Successfully minted RTB ${rtbId} on-chain. TX: ${result.txHash}`);
    } else if (type === "CONVERT_RTB_TO_RTT") {
      const { rtbId, rttId, rtbTokenId } = payload;
      if (!rtbTokenId) throw new Error("RTB token ID is required for conversion");
      const result = await blockchainRelayer.convertRTBToRTTOnChain(rtbTokenId);

      await pool.query(
        "UPDATE rtts SET token_id = ?, mint_tx_hash = ? WHERE id = ?",
        [result.rttTokenId, result.txHash, rttId]
      );
      await pool.query("UPDATE rtbs SET status = 'BURNED' WHERE id = ?", [rtbId]);
      await pool.query("UPDATE rtts SET status = 'MINTED' WHERE id = ?", [rttId]);

      await pool.query(
        "UPDATE outbox_events SET status = 'PROCESSED', updated_at = NOW() WHERE aggregate_id = ? AND event_type = 'CONVERT_RTB_TO_RTT'",
        [rttId]
      );
      console.log(`[BullMQ Worker] Converted RTB #${rtbTokenId} -> RTT ${rttId} on-chain. TX: ${result.txHash}`);
    } else if (type === "TRANSFER_RTT") {
      const { rttId, fromAddress, toAddress, tokenId } = payload;
      if (!tokenId) throw new Error("RTT token ID is required for transfer");
      const result = await blockchainRelayer.transferRTTOnChain(fromAddress, toAddress, tokenId);

      await pool.query("UPDATE transfers SET tx_hash = ? WHERE asset_id = ? AND tx_hash IS NULL", [result.txHash, rttId]);
      await pool.query("UPDATE rtts SET owner_wallet = pending_owner_wallet, pending_owner_wallet = NULL, status = 'MINTED' WHERE id = ?", [rttId]);
      await pool.query(
        "UPDATE outbox_events SET status = 'PROCESSED', updated_at = NOW() WHERE aggregate_id = ? AND event_type = 'TRANSFER_RTT'",
        [rttId]
      );
      console.log(`[BullMQ Worker] Transferred RTT ${rttId} on-chain. TX: ${result.txHash}`);
    } else if (type === "EXECUTE_OPERATOR_SALE") {
      const { listingId, rttId, buyerAddress, feeAmount } = payload;
      const result = await blockchainRelayer.executeOperatorSaleOnChain(listingId, buyerAddress, feeAmount);

      await pool.query("UPDATE transfers SET tx_hash = ? WHERE asset_id = ? AND tx_hash IS NULL", [result.txHash, rttId]);
      await pool.query("UPDATE rtts SET owner_wallet = pending_owner_wallet, pending_owner_wallet = NULL, status = 'MINTED' WHERE id = ?", [rttId]);
      await pool.query("UPDATE listings SET status = 'SOLD' WHERE id = ?", [listingId]);
      await pool.query(
        "UPDATE outbox_events SET status = 'PROCESSED', updated_at = NOW() WHERE aggregate_id = ? AND event_type = 'EXECUTE_OPERATOR_SALE'",
        [listingId]
      );
      console.log(`[BullMQ Worker] Executed Resale Operator Sale for listing ${listingId}. TX: ${result.txHash}`);
    } else if (type === "REGISTER_TICKET") {
      const { ticketId, ticketHash, eventId, rttTokenId } = payload;
      const result = await blockchainRelayer.registerTicketOnChain(ticketHash, eventId, rttTokenId);

      await pool.query(
        "INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, status, confirmed_at) VALUES (UUID(), ?, 'REGISTER_TICKET', 'TICKET', ?, 'CONFIRMED', NOW())",
        [result.txHash, ticketId]
      );
      await pool.query(
        "UPDATE outbox_events SET status = 'PROCESSED', updated_at = NOW() WHERE aggregate_id = ? AND event_type = 'REGISTER_TICKET'",
        [ticketId]
      );
    } else if (type === "MARK_TICKET_USED") {
      const { ticketId, ticketHash } = payload;
      const result = await blockchainRelayer.markTicketUsedOnChain(ticketHash);

      await pool.query(
        "INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, status, confirmed_at) VALUES (UUID(), ?, 'MARK_USED', 'TICKET', ?, 'CONFIRMED', NOW())",
        [result.txHash, ticketId]
      );
      await pool.query(
        "UPDATE outbox_events SET status = 'PROCESSED', updated_at = NOW() WHERE aggregate_id = ? AND event_type = 'MARK_TICKET_USED'",
        [ticketId]
      );
      console.log(`[BullMQ Worker] Marked ticket ${ticketId} USED on-chain. TX: ${result.txHash}`);
    }
  },
  { connection: redisConfig, concurrency: Number(process.env.WORKER_CONCURRENCY || 4) }
  );
}

const blockchainWorker = process.env.PROCESS_ROLE === "worker" || (process.env.APP_MODE !== "pilot" && process.env.APP_MODE !== "production" && !process.env.PROCESS_ROLE)
  ? createBlockchainWorker()
  : null;

if (blockchainWorker) {
  blockchainWorker.on("failed", async (job, err) => {
    console.error(`[BullMQ Worker] Job ${job?.id} failed with error:`, err.message);
    if (!job?.id) return;
    const finalBullAttempt = job.attemptsMade >= Number(job.opts.attempts || 1);
    if (!finalBullAttempt) {
      await pool.query("UPDATE outbox_events SET last_error = ? WHERE id = ? AND status = 'PROCESSING'", [err.message.slice(0, 2000), job.id]);
      return;
    }
    await pool.query(
      `UPDATE outbox_events SET status = IF(retry_count >= 5, 'FAILED', 'PENDING'), last_error = ?,
       next_retry_at = IF(retry_count >= 5, NULL, DATE_ADD(NOW(), INTERVAL POW(2, LEAST(retry_count, 8)) MINUTE)),
       dead_lettered_at = IF(retry_count >= 5, NOW(), NULL), processing_started_at = NULL
       WHERE id = ? AND status <> 'PROCESSED'`,
      [err.message.slice(0, 2000), job.id]
    );
  });
}

module.exports = {
  blockchainQueue,
  blockchainWorker,
};
