require("dotenv").config();
const { validateRuntimeConfig } = require("./config/runtime");
validateRuntimeConfig(process.env);
const app = require("./app");
const pool = require("./config/database");
const redis = require("./config/redis");
const orderCleanupService = require("./services/orderCleanup.service");

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    // Verify DB connection
    const connection = await pool.getConnection();
    console.log(" Connected to MySQL database successfully");
    connection.release();

    orderCleanupService.start(60000); // Cleanup every 60s

    const server = app.listen(PORT, "0.0.0.0", () => {
      console.log(`==========================================`);
      console.log(` VietTicket Backend API running on port: ${PORT} (0.0.0.0)`);
      console.log(` Health check: http://localhost:${PORT}/health`);
      console.log(` Process role: API (order cleanup active)`);
      console.log(`==========================================`);
    });
    const shutdown = async (signal) => {
      console.log(`Received ${signal}; shutting down API`);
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
    console.error(" Server startup failed:", err);
    process.exit(1);
  }
}

startServer();
