const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { validateRuntimeConfig } = require("./config/runtime");
const { errorHandler } = require("./middlewares/error.middleware");
const { createObservabilityGuard } = require("./middlewares/observability.middleware");
const { RedisRateLimitStore } = require("./middlewares/redisRateLimitStore");
const { buildAccountRateLimitKey } = require("./middlewares/accountRateLimitKey");
const logger = require("./utils/logger");
const { HttpMetricsRegistry } = require("./observability/httpMetrics");
const { createRequestObservability } = require("./observability/httpMiddleware");
const { createReadinessCheck, runtimeLifecycle } = require("./observability/readiness");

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
const httpMetrics = new HttpMetricsRegistry();
const redis = require("./config/redis");
const pool = require("./config/database");
const observabilityGuard = createObservabilityGuard({ secureMode: runtime.secureMode, token: runtime.observabilityToken });
const checkReadiness = createReadinessCheck({
  pool, redis, lifecycle: runtimeLifecycle,
  expectedSchemaVersion: runtime.expectedSchemaVersion,
  timeoutMs: runtime.readinessTimeoutMs,
});
let expectedEventLoopTick = Date.now() + 5000;
const eventLoopMonitor = setInterval(() => {
  const now = Date.now();
  httpMetrics.setEventLoopLag(Math.max(0, now - expectedEventLoopTick) / 1000);
  expectedEventLoopTick = now + 5000;
}, 5000);
eventLoopMonitor.unref();

function sharedRateLimitStore(prefix) {
  return runtime.secureMode ? new RedisRateLimitStore({ redis, prefix: `rate-limit:${prefix}:` }) : undefined;
}

function withTimeout(promise, timeoutMs = 1500) {
  return Promise.race([
    promise,
    new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error("Observability probe timed out")), timeoutMs); timer.unref(); }),
  ]);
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
app.use(createRequestObservability({ registry: httpMetrics, logger }));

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
function liveness(_req, res) {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
}
app.get("/health", liveness);
app.get("/live", liveness);

app.get("/ready", async (req, res) => {
  const result = await checkReadiness();
  res.status(result.ready ? 200 : 503).json({ status: result.ready ? "ready" : "not_ready", reason: result.reason });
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
  let outboxOldestSeconds = 0;
  let outboxDeadLetters = 0;
  let queueWaiting = 0;
  let queueActive = 0;
  let queueDelayed = 0;
  let queueFailed = 0;
  let paymentMismatchesOpen = 0;
  let blockchainCircuitOpen = 0;
  let relayerBalanceWei = "0";
  let checkinConflictsOpen = 0;
  let checkinRejectedTotal = 0;
  let checkinProcessingStale = 0;
  let resaleEscrowPending = 0;
  let resaleRefundsPending = 0;
  let resalePayoutsPending = 0;
  try {
    const pool = require("./config/database");
    const [[outboxRows], [attemptRows], [conflictRows], [resaleRows], [mismatchRows], [circuitRows]] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) count,
                COALESCE(MAX(TIMESTAMPDIFF(SECOND, created_at, NOW())), 0) oldest_seconds,
                SUM(status = 'FAILED' OR dead_lettered_at IS NOT NULL) dead_letters
         FROM outbox_events WHERE status IN ('PENDING','FAILED','PROCESSING')`
      ),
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
      pool.query(
        `SELECT COUNT(*) count FROM operational_issues
         WHERE issue_type IN ('PAYMENT_MISMATCH','RESALE_PAYMENT_MISMATCH')
           AND status IN ('OPEN','ACKNOWLEDGED')`
      ),
      pool.query("SELECT COUNT(*) count FROM blockchain_circuit_breakers WHERE state = 'OPEN'"),
    ]);
    pendingOutbox = Number(outboxRows[0]?.count || 0);
    outboxOldestSeconds = Number(outboxRows[0]?.oldest_seconds || 0);
    outboxDeadLetters = Number(outboxRows[0]?.dead_letters || 0);
    checkinRejectedTotal = Number(attemptRows[0]?.rejected_count || 0);
    checkinProcessingStale = Number(attemptRows[0]?.stale_count || 0);
    checkinConflictsOpen = Number(conflictRows[0]?.count || 0);
    resaleEscrowPending = Number(resaleRows[0]?.escrow_pending || 0);
    resaleRefundsPending = Number(resaleRows[0]?.refunds_pending || 0);
    resalePayoutsPending = Number(resaleRows[0]?.payouts_pending || 0);
    paymentMismatchesOpen = Number(mismatchRows[0]?.count || 0);
    blockchainCircuitOpen = Number(circuitRows[0]?.count || 0);
  } catch (error) {
    logger.warn("metrics_database_probe_failed", { error });
  }
  try {
    const { blockchainQueue } = require("./queue/blockchainQueue.client");
    const counts = await withTimeout(blockchainQueue.getJobCounts("waiting", "active", "delayed", "failed"));
    queueWaiting = Number(counts.waiting || 0);
    queueActive = Number(counts.active || 0);
    queueDelayed = Number(counts.delayed || 0);
    queueFailed = Number(counts.failed || 0);
  } catch (error) {
    logger.warn("metrics_queue_probe_failed", { error });
  }
  try {
    const address = process.env.RELAYER_SIGNER_ADDRESS;
    if (/^0x[0-9a-f]{40}$/i.test(address || "")) {
      const { provider } = require("./config/blockchain");
      relayerBalanceWei = String(await withTimeout(provider.getBalance(address)));
    }
  } catch (error) {
    logger.warn("metrics_relayer_probe_failed", { error });
  }
  res.type("text/plain; version=0.0.4").send(httpMetrics.toPrometheus() + [
    "# HELP vietticket_uptime_seconds Process uptime", "# TYPE vietticket_uptime_seconds gauge", `vietticket_uptime_seconds ${process.uptime()}`,
    "# TYPE vietticket_process_resident_memory_bytes gauge", `vietticket_process_resident_memory_bytes ${memoryUsage.rss}`,
    "# TYPE vietticket_process_heap_used_bytes gauge", `vietticket_process_heap_used_bytes ${memoryUsage.heapUsed}`,
    "# TYPE vietticket_outbox_pending gauge", `vietticket_outbox_pending ${pendingOutbox}`,
    "# HELP vietticket_outbox_oldest_seconds Age of the oldest unfinished outbox event", "# TYPE vietticket_outbox_oldest_seconds gauge", `vietticket_outbox_oldest_seconds ${outboxOldestSeconds}`,
    "# HELP vietticket_outbox_dead_letter_total Dead-lettered outbox events", "# TYPE vietticket_outbox_dead_letter_total gauge", `vietticket_outbox_dead_letter_total ${outboxDeadLetters}`,
    "# TYPE vietticket_blockchain_queue_waiting gauge", `vietticket_blockchain_queue_waiting ${queueWaiting}`,
    "# TYPE vietticket_blockchain_queue_active gauge", `vietticket_blockchain_queue_active ${queueActive}`,
    "# TYPE vietticket_blockchain_queue_delayed gauge", `vietticket_blockchain_queue_delayed ${queueDelayed}`,
    "# TYPE vietticket_blockchain_queue_failed gauge", `vietticket_blockchain_queue_failed ${queueFailed}`,
    "# HELP vietticket_payment_mismatches_open Unresolved primary or resale payment mismatches", "# TYPE vietticket_payment_mismatches_open gauge", `vietticket_payment_mismatches_open ${paymentMismatchesOpen}`,
    "# HELP vietticket_relayer_balance_wei Relayer native-token balance in wei", "# TYPE vietticket_relayer_balance_wei gauge", `vietticket_relayer_balance_wei ${relayerBalanceWei}`,
    "# HELP vietticket_blockchain_circuit_open Open blockchain delivery circuit breakers", "# TYPE vietticket_blockchain_circuit_open gauge", `vietticket_blockchain_circuit_open ${blockchainCircuitOpen}`,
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
