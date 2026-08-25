const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const { validateRuntimeConfig } = require("./config/runtime");
const { errorHandler } = require("./middlewares/error.middleware");
const { createObservabilityGuard } = require("./middlewares/observability.middleware");
const { RedisRateLimitStore } = require("./middlewares/redisRateLimitStore");
const { buildAccountRateLimitKey } = require("./middlewares/accountRateLimitKey");

// Routes
const authRoutes = require("./routes/auth.routes");
const eventRoutes = require("./routes/events.routes");
const ticketRoutes = require("./routes/tickets.routes");
const marketplaceRoutes = require("./routes/marketplace.routes");
const checkinRoutes = require("./routes/checkin.routes");
const organizerRoutes = require("./routes/organizer.routes");
const { createPaymentRouter } = require("./routes/payment.routes");
const paymentController = require("./controllers/payment.controller");
const { authenticate } = require("./middlewares/auth.middleware");
const waitingRoomRoutes = require("./routes/waitingRoom.routes");

const app = express();
const runtime = validateRuntimeConfig(process.env);
const metrics = { requests: 0, errors: 0, startedAt: Date.now() };
const redis = require("./config/redis");
const observabilityGuard = createObservabilityGuard({ secureMode: runtime.secureMode, token: runtime.observabilityToken });

function sharedRateLimitStore(prefix) {
  return runtime.secureMode ? new RedisRateLimitStore({ redis, prefix: `rate-limit:${prefix}:` }) : undefined;
}

// Security Middlewares
app.set("trust proxy", runtime.trustProxy);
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
  store: sharedRateLimitStore("api"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many requests, please try again later." },
});
app.use("/api/", limiter);
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: buildAccountRateLimitKey,
  store: sharedRateLimitStore("auth"),
  standardHeaders: true,
  legacyHeaders: false,
});
const criticalLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, store: sharedRateLimitStore("critical"), standardHeaders: true, legacyHeaders: false });
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/forgot-password", authLimiter);
app.use("/api/auth/reset-password", authLimiter);
app.use("/api/auth/resend-verification", authLimiter);
app.use("/api/auth/logout", authLimiter);
app.use("/api/tickets/purchase-rtb", criticalLimiter);
app.use("/api/checkins/verify", criticalLimiter);
app.use("/api/payments/payos-webhook", criticalLimiter);
app.use("/api/marketplace/listings/:id/buy", criticalLimiter);
app.use("/api/marketplace/resale-orders/:id/payos", criticalLimiter);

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

app.get("/health/deep", observabilityGuard, async (req, res) => {
  const pool = require("./config/database");
  const redis = require("./config/redis");
  const { provider } = require("./config/blockchain");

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
    results.services.mysql = { status: "unhealthy" };
    results.status = "degraded";
  }

  // 2. Redis ping
  try {
    const pong = await redis.ping();
    results.services.redis = { status: "healthy", ping: pong === "PONG" };
  } catch (err) {
    results.services.redis = { status: "unhealthy" };
    results.status = "degraded";
  }

  // 3. Blockchain EVM provider check
  try {
    if (provider) {
      const blockNumber = await provider.getBlockNumber();
      results.services.blockchain = { status: "healthy", currentBlock: blockNumber };
    } else {
      results.services.blockchain = { status: "unhealthy" };
    }
  } catch (err) {
    results.services.blockchain = { status: "unhealthy" };
    results.status = "degraded";
  }

  const statusCode = results.status === "ok" ? 200 : 503;
  res.status(statusCode).json(results);
});

app.get("/metrics", observabilityGuard, async (req, res) => {
  const memoryUsage = process.memoryUsage();
  let pendingOutbox = 0;
  let checkinConflictsOpen = 0;
  let checkinRejectedTotal = 0;
  let checkinProcessingStale = 0;
  let resaleEscrowPending = 0;
  let resaleRefundsPending = 0;
  let resalePayoutsPending = 0;
  try {
    const pool = require("./config/database");
    const [[outboxRows], [attemptRows], [conflictRows], [resaleRows]] = await Promise.all([
      pool.query("SELECT COUNT(*) count FROM outbox_events WHERE status IN ('PENDING','FAILED','PROCESSING')"),
      pool.query(
        `SELECT SUM(result = 'REJECTED') rejected_count,
                SUM(result = 'PROCESSING' AND reported_at < DATE_SUB(NOW(), INTERVAL 2 MINUTE)) stale_count
         FROM checkin_attempts`
      ),
      pool.query("SELECT COUNT(*) count FROM operational_issues WHERE issue_type = 'CHECKIN_CONFLICT' AND status IN ('OPEN','ACKNOWLEDGED')"),
      pool.query(
        `SELECT SUM(status IN ('PENDING_CHAIN','COMPENSATING','REFUND_PENDING')) escrow_pending,
                SUM(status IN ('COMPENSATING','REFUND_PENDING')) refunds_pending,
                SUM(status = 'SETTLED' AND payout_status IN ('ELIGIBLE','APPROVED')) payouts_pending
         FROM resale_orders`
      ),
    ]);
    pendingOutbox = Number(outboxRows[0]?.count || 0);
    checkinRejectedTotal = Number(attemptRows[0]?.rejected_count || 0);
    checkinProcessingStale = Number(attemptRows[0]?.stale_count || 0);
    checkinConflictsOpen = Number(conflictRows[0]?.count || 0);
    resaleEscrowPending = Number(resaleRows[0]?.escrow_pending || 0);
    resaleRefundsPending = Number(resaleRows[0]?.refunds_pending || 0);
    resalePayoutsPending = Number(resaleRows[0]?.payouts_pending || 0);
  } catch {}
  res.type("text/plain; version=0.0.4").send([
    "# HELP vietticket_uptime_seconds Process uptime", "# TYPE vietticket_uptime_seconds gauge", `vietticket_uptime_seconds ${process.uptime()}`,
    "# TYPE vietticket_http_requests_total counter", `vietticket_http_requests_total ${metrics.requests}`,
    "# TYPE vietticket_http_errors_total counter", `vietticket_http_errors_total ${metrics.errors}`,
    "# TYPE vietticket_process_resident_memory_bytes gauge", `vietticket_process_resident_memory_bytes ${memoryUsage.rss}`,
    "# TYPE vietticket_outbox_pending gauge", `vietticket_outbox_pending ${pendingOutbox}`,
    "# HELP vietticket_checkin_conflicts_open Unresolved cross-gate check-in conflicts", "# TYPE vietticket_checkin_conflicts_open gauge", `vietticket_checkin_conflicts_open ${checkinConflictsOpen}`,
    "# HELP vietticket_checkin_rejected_total Persisted rejected check-in attempts", "# TYPE vietticket_checkin_rejected_total counter", `vietticket_checkin_rejected_total ${checkinRejectedTotal}`,
    "# HELP vietticket_checkin_processing_stale Check-in attempts processing for more than two minutes", "# TYPE vietticket_checkin_processing_stale gauge", `vietticket_checkin_processing_stale ${checkinProcessingStale}`,
    "# HELP vietticket_resale_escrow_pending Paid resale orders not yet settled or refunded", "# TYPE vietticket_resale_escrow_pending gauge", `vietticket_resale_escrow_pending ${resaleEscrowPending}`,
    "# HELP vietticket_resale_refunds_pending Resale compensations waiting for refund", "# TYPE vietticket_resale_refunds_pending gauge", `vietticket_resale_refunds_pending ${resaleRefundsPending}`,
    "# HELP vietticket_resale_payouts_pending Settled resale orders waiting for seller payout", "# TYPE vietticket_resale_payouts_pending gauge", `vietticket_resale_payouts_pending ${resalePayoutsPending}`,
  ].join("\n") + "\n");
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api/marketplace", marketplaceRoutes);
app.use("/api/checkins", checkinRoutes);
app.use("/api/organizer", organizerRoutes);
app.use("/api/payments", createPaymentRouter({ secureMode: runtime.secureMode, paymentController, authenticate }));
app.use("/api/waiting-room", waitingRoomRoutes);

// Error Handler
app.use(errorHandler);

module.exports = app;
