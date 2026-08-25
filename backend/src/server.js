require("dotenv").config();
const { validateRuntimeConfig } = require("./config/runtime");
validateRuntimeConfig(process.env);
const app = require("./app");
const pool = require("./config/database");
const redis = require("./config/redis");
const orderCleanupService = require("./services/orderCleanup.service");
const logger = require("./utils/logger");
const { runtimeLifecycle } = require("./observability/readiness");

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    // Verify DB connection
    const connection = await pool.getConnection();
    console.log(" Connected to MySQL database successfully");
    connection.release();

    orderCleanupService.start(60000); // Cleanup every 60s

    const server = app.listen(PORT, "0.0.0.0", () => {
      runtimeLifecycle.markReady();
      logger.info("api_started", { port: Number(PORT), processRole: "api" });
    });
    const shutdown = async (signal) => {
      runtimeLifecycle.beginDrain();
      logger.info("api_draining", { signal });
      orderCleanupService.stop();
      server.close(async () => {
        await Promise.allSettled([pool.end(), redis.quit()]);
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 10000).unref();
    };
    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));
  } catch (err) {
    logger.error("api_startup_failed", { error: err });
    process.exit(1);
  }
}

startServer();
