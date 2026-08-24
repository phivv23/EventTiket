const { Queue } = require("bullmq");
const redis = require("../config/redis");

const redisConfig = redis.redisConfig || {
  host: process.env.REDIS_HOST || "localhost",
  port: Number(process.env.REDIS_PORT || 6379),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
};

const BLOCKCHAIN_QUEUE_NAME = "blockchain-queue";
const blockchainQueue = new Queue(BLOCKCHAIN_QUEUE_NAME, {
  connection: redisConfig,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: 100,
    removeOnFail: 500,
  },
});

module.exports = { BLOCKCHAIN_QUEUE_NAME, blockchainQueue, redisConfig };
