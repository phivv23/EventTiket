const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { ReconciliationService } = require("../src/services/reconciliation.service");

test("daily reconciliation creates idempotent operations issues for every M2 mismatch class", async () => {
  const calls = [];
  const pool = { async query(sql, params = []) {
    calls.push({ sql, params });
    if (sql.includes("RESALE_")) return [[], []];
    if (sql.includes("PAYMENT_RECONCILIATION")) return [[{ entity_id: "order-payment", details: "{}" }], []];
    if (sql.includes("LEDGER_RECONCILIATION")) return [[{ entity_id: "ledger-1", details: "{}" }], []];
    if (sql.includes("FULFILLMENT_RECONCILIATION")) return [[{ entity_id: "order-stuck", details: "{}" }], []];
    if (sql.includes("REFUND_RECONCILIATION")) return [[{ entity_id: "refund-stuck", details: "{}" }], []];
    if (sql.includes("OUTBOX_RECONCILIATION")) return [[{ entity_id: "outbox-1", details: "{}" }], []];
    if (sql.includes("PROVIDER_RECONCILIATION")) return [[{ entity_id: "attempt-1", details: "{}" }], []];
    return [{ affectedRows: 1 }, []];
  } };
  const summary = await new ReconciliationService({ pool }).run();
  assert.deepEqual(summary, {
    paymentMismatch: 1,
    ledgerImbalance: 1,
    fulfillmentTimeout: 1,
    refundPending: 1,
    outboxChainMismatch: 1,
    providerTimeout: 1,
    resalePaymentMismatch: 0,
    resaleChainTimeout: 0,
    resaleRefundPending: 0,
    resalePayoutPending: 0,
    total: 6,
  });
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO operational_issues")).length, 6);
  assert.equal(calls.filter((call) => call.sql.includes("ON DUPLICATE KEY UPDATE")).length, 6);
});

test("reconciliation has a dedicated process and protected back-office HTTP route", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
  const entrypoint = fs.readFileSync(path.join(__dirname, "..", "src", "reconcile.js"), "utf8");
  const routes = fs.readFileSync(path.join(__dirname, "..", "src", "routes", "organizer.routes.js"), "utf8");
  const compose = fs.readFileSync(path.join(__dirname, "..", "..", "docker-compose.prod.yml"), "utf8");
  const exampleEnv = fs.readFileSync(path.join(__dirname, "..", "..", ".env.example"), "utf8");
  assert.equal(pkg.scripts["start:reconcile"], "node src/reconcile.js");
  assert.match(entrypoint, /reconciliationService\.run\(\)/);
  assert.match(routes, /operations\/issues.*authenticate.*authorize\("ADMIN"\).*getOperationalIssues/s);
  assert.match(compose, /reconciliation:[\s\S]*command: \["node", "src\/reconcile\.js"\]/);
  assert.match(compose, /RECONCILIATION_INTERVAL_MS:/);
  assert.match(compose, /PLATFORM_FEE_PERCENT:/);
  assert.match(exampleEnv, /RECONCILIATION_INTERVAL_MS=86400000/);
  assert.match(exampleEnv, /PLATFORM_FEE_PERCENT=5/);
});

test("secure runtime validates the reconciliation interval and commercial fee", () => {
  const { REQUIRED_SECURE_KEYS, validateRuntimeConfig } = require("../src/config/runtime");
  const env = Object.fromEntries(REQUIRED_SECURE_KEYS.map((key) => [key, "valid-value"]));
  Object.assign(env, {
    APP_MODE: "pilot",
    JWT_ACCESS_SECRET: "access-secret",
    JWT_REFRESH_SECRET: "refresh-secret",
    PII_ENCRYPTION_KEY: "pii-key",
    CREDENTIAL_ENCRYPTION_KEY: "credential-key",
    CHAIN_ID: "43113",
    BLOCKCHAIN_CONFIRMATIONS: "2",
    WORKER_CONCURRENCY: "2",
    OUTBOX_POLL_INTERVAL_MS: "5000",
    OUTBOX_PROCESSING_LEASE_MS: "120000",
    RECONCILIATION_INTERVAL_MS: "86400000",
    READINESS_TIMEOUT_MS: "1500",
    PLATFORM_FEE_PERCENT: "5",
    LAUNCH_STAGE: "R0",
    PILOT_EVENT_IDS: "event-r0",
    PAYOS_ENVIRONMENT: "sandbox",
    ENABLE_RESALE: "false",
    ENABLE_OFFLINE_CHECKIN: "false",
    LAUNCH_MUTATIONS_ENABLED: "false",
  });
  assert.equal(validateRuntimeConfig(env).platformFeePercent, 5);
  assert.throws(
    () => validateRuntimeConfig({ ...env, PLATFORM_FEE_PERCENT: "101" }),
    /PLATFORM_FEE_PERCENT/
  );
});
