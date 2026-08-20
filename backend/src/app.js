const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const { validateRuntimeConfig } = require("./config/runtime");
const { errorHandler } = require("./middlewares/error.middleware");

// Routes
const authRoutes = require("./routes/auth.routes");
const eventRoutes = require("./routes/events.routes");
const ticketRoutes = require("./routes/tickets.routes");
const marketplaceRoutes = require("./routes/marketplace.routes");
const checkinRoutes = require("./routes/checkin.routes");
const organizerRoutes = require("./routes/organizer.routes");
const paymentRoutes = require("./routes/payment.routes");
const waitingRoomRoutes = require("./routes/waitingRoom.routes");

const app = express();
const runtime = validateRuntimeConfig(process.env);
const metrics = { requests: 0, errors: 0, startedAt: Date.now() };

// Security Middlewares
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: runtime.secureMode ? undefined : false }));
app.use(cors({
  origin(origin, callback) {
    if (!origin || runtime.corsOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed"));
  },
  credentials: true,
}));
app.use(express.json({ limit: "256kb", verify: (req, _res, buf) => { req.rawBody = Buffer.from(buf); } }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  req.requestId = req.get("x-request-id") || crypto.randomUUID();
  res.setHeader("x-request-id", req.requestId);
  metrics.requests++;
  res.on("finish", () => { if (res.statusCode >= 500) metrics.errors++; });
  next();
});
app.use(morgan(runtime.secureMode ? "combined" : "dev"));

// Rate limiting (Anti-bot Layer 4)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: { success: false, message: "Too many requests, please try again later." },
});
app.use("/api/", limiter);
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
const criticalLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/tickets/purchase-rtb", criticalLimiter);
app.use("/api/checkins/verify", criticalLimiter);

// Health & Metrics check
app.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.get("/ready", async (req, res) => {
  try {
    const pool = require("./config/database");
    const redis = require("./config/redis");
    await Promise.all([pool.query("SELECT 1"), redis.ping()]);
    res.json({ status: "ready" });
  } catch {
    res.status(503).json({ status: "not_ready" });
  }
});

app.get("/health/deep", async (req, res) => {
  const pool = require("./config/database");
  const redis = require("./config/redis");
  const { provider } = require("./blockchain/contracts");

  const results = {
    status: "ok",
    timestamp: new Date().toISOString(),
    services: {
      mysql: { status: "unknown" },
      redis: { status: "unknown" },
      blockchain: { status: "unknown" },
    },
  };

  // 1. MySQL ping
  try {
    const [rows] = await pool.query("SELECT 1 as ping");
    results.services.mysql = { status: "healthy", ping: rows[0].ping === 1 };
  } catch (err) {
    results.services.mysql = { status: "unhealthy", error: err.message };
    results.status = "degraded";
  }

  // 2. Redis ping
  try {
    const pong = await redis.ping();
    results.services.redis = { status: "healthy", ping: pong === "PONG" };
  } catch (err) {
    results.services.redis = { status: "unhealthy", error: err.message };
    results.status = "degraded";
  }

  // 3. Blockchain EVM provider check
  try {
    if (provider) {
      const blockNumber = await provider.getBlockNumber();
      results.services.blockchain = { status: "healthy", currentBlock: blockNumber };
    } else {
      results.services.blockchain = { status: "unhealthy", error: "Provider not initialized" };
    }
  } catch (err) {
    results.services.blockchain = { status: "unhealthy", error: err.message };
    results.status = "degraded";
  }

  const statusCode = results.status === "ok" ? 200 : 503;
  res.status(statusCode).json(results);
});

app.get("/metrics", async (req, res) => {
  const memoryUsage = process.memoryUsage();
  let pendingOutbox = 0;
  try {
    const pool = require("./config/database");
    const [rows] = await pool.query("SELECT COUNT(*) count FROM outbox_events WHERE status IN ('PENDING','FAILED','PROCESSING')");
    pendingOutbox = Number(rows[0].count);
  } catch {}
  res.type("text/plain; version=0.0.4").send([
    "# HELP vietticket_uptime_seconds Process uptime", "# TYPE vietticket_uptime_seconds gauge", `vietticket_uptime_seconds ${process.uptime()}`,
    "# TYPE vietticket_http_requests_total counter", `vietticket_http_requests_total ${metrics.requests}`,
    "# TYPE vietticket_http_errors_total counter", `vietticket_http_errors_total ${metrics.errors}`,
    "# TYPE vietticket_process_resident_memory_bytes gauge", `vietticket_process_resident_memory_bytes ${memoryUsage.rss}`,
    "# TYPE vietticket_outbox_pending gauge", `vietticket_outbox_pending ${pendingOutbox}`,
  ].join("\n") + "\n");
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api/marketplace", marketplaceRoutes);
app.use("/api/checkins", checkinRoutes);
app.use("/api/organizer", organizerRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/waiting-room", waitingRoomRoutes);

// Error Handler
app.use(errorHandler);

module.exports = app;
