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
const blockchainWorker = new Worker(
  BLOCKCHAIN_QUEUE_NAME,
  async (job) => {
    const { type, payload } = job.data;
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

      console.log(`[BullMQ Worker] Successfully minted RTB ${rtbId} on-chain. TX: ${result.txHash}`);
    } else if (type === "REGISTER_TICKET") {
      const { ticketId, ticketHash, eventId, rttTokenId } = payload;
      const result = await blockchainRelayer.registerTicketOnChain(ticketHash, eventId, rttTokenId);

      await pool.query(
        "INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, status, confirmed_at) VALUES (UUID(), ?, 'REGISTER_TICKET', 'TICKET', ?, 'CONFIRMED', NOW())",
        [result.txHash, ticketId]
      );
    } else if (type === "MARK_TICKET_USED") {
      const { ticketId, ticketHash } = payload;
      const result = await blockchainRelayer.markTicketUsedOnChain(ticketHash);

      await pool.query(
        "INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, status, confirmed_at) VALUES (UUID(), ?, 'MARK_USED', 'TICKET', ?, 'CONFIRMED', NOW())",
        [result.txHash, ticketId]
      );
    }
  },
  { connection: redisConfig }
);

blockchainWorker.on("failed", (job, err) => {
  console.error(`[BullMQ Worker] Job ${job?.id} failed with error:`, err.message);
});

module.exports = {
  blockchainQueue,
  blockchainWorker,
};
