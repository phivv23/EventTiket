require("dotenv").config();
const app = require("./app");
const pool = require("./config/database");
const redis = require("./config/redis");
require("./queue/blockchain.queue"); // initializes worker

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    // Verify DB connection
    const connection = await pool.getConnection();
    console.log(" Connected to MySQL database successfully");
    connection.release();

    app.listen(PORT, "0.0.0.0", () => {
      console.log(`==========================================`);
      console.log(` VietTicket Backend API running on port: ${PORT} (0.0.0.0)`);
      console.log(` Health check: http://localhost:${PORT}/health`);
      console.log(`==========================================`);
    });
  } catch (err) {
    console.error(" Server startup failed:", err);
    process.exit(1);
  }
}

startServer();
