require("dotenv").config();
process.env.PROCESS_ROLE = "worker";
require("./config/runtime").validateRuntimeConfig(process.env);
const pool = require("./config/database");
const redis = require("./config/redis");
const { blockchainQueue, blockchainWorker } = require("./queue/blockchain.queue");

async function shutdown() {
  await Promise.allSettled([blockchainWorker?.close(), blockchainQueue.close(), pool.end(), redis.quit()]);
  process.exit(0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
