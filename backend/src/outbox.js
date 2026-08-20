require("dotenv").config();
process.env.PROCESS_ROLE = "outbox";
require("./config/runtime").validateRuntimeConfig(process.env);
const pool = require("./config/database");
const redis = require("./config/redis");
const poller = require("./services/outboxPoller.service");

poller.start(Number(process.env.OUTBOX_POLL_INTERVAL_MS || 5000));
async function shutdown() {
  poller.stop();
  await Promise.allSettled([pool.end(), redis.quit()]);
  process.exit(0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
