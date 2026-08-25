const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function secureEnv(overrides = {}) {
  const { REQUIRED_SECURE_KEYS } = require("../src/config/runtime");
  const env = Object.fromEntries(REQUIRED_SECURE_KEYS.map((key) => [key, "value"]));
  return {
    ...env,
    APP_MODE: "pilot",
    PROCESS_ROLE: "api",
    JWT_ACCESS_SECRET: "access-secret",
    JWT_REFRESH_SECRET: "refresh-secret",
    PII_ENCRYPTION_KEY: "pii-secret",
    CREDENTIAL_ENCRYPTION_KEY: "credential-secret",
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
    LAUNCH_MUTATIONS_ENABLED: "true",
    ...overrides,
  };
}

test("M8 secure runtime fails closed for invalid launch-stage combinations", () => {
  const { validateRuntimeConfig } = require("../src/config/runtime");
  assert.throws(() => validateRuntimeConfig(secureEnv({ LAUNCH_STAGE: "" })), /LAUNCH_STAGE/);
  assert.throws(() => validateRuntimeConfig(secureEnv({ PILOT_EVENT_IDS: "" })), /PILOT_EVENT_IDS/);
  assert.throws(() => validateRuntimeConfig(secureEnv({ PAYOS_ENVIRONMENT: "live" })), /sandbox|R0/i);
  assert.throws(() => validateRuntimeConfig(secureEnv({ ENABLE_RESALE: "true" })), /resale|R0/i);
  assert.throws(() => validateRuntimeConfig(secureEnv({ LAUNCH_STAGE: "R1", ENABLE_OFFLINE_CHECKIN: "true" })), /offline|R1/i);
  assert.throws(() => validateRuntimeConfig(secureEnv({ LAUNCH_MUTATIONS_ENABLED: "invalid" })), /LAUNCH_MUTATIONS_ENABLED/);
});

test("M8 runtime stop switch blocks new commercial mutations but preserves online gate operations", () => {
  const { LaunchPolicy } = require("../src/release/launchPolicy");
  const stopped = new LaunchPolicy({
    secureMode: true,
    stage: "R0",
    approvedEventIds: ["event-r0"],
    mutationsEnabled: false,
  });
  assert.throws(() => stopped.assertEvent("event-r0", "purchase"), (error) => error.code === "LAUNCH_STOPPED");
  assert.throws(() => stopped.assertResale("event-r0"), (error) => error.code === "LAUNCH_STOPPED");
  assert.throws(() => stopped.assertOfflineCheckin("event-r0"), (error) => error.code === "LAUNCH_STOPPED");
  assert.equal(stopped.assertEvent("event-r0", "online_checkin"), true);
});

test("M8 launch policy restricts event scope and requires explicit R2 feature opt-in", () => {
  const { LaunchPolicy } = require("../src/release/launchPolicy");
  const r0 = new LaunchPolicy({ secureMode: true, stage: "R0", approvedEventIds: ["event-r0"] });
  assert.equal(r0.assertEvent("event-r0", "purchase"), true);
  assert.throws(() => r0.assertEvent("event-other", "purchase"), (error) => error.code === "EVENT_OUTSIDE_LAUNCH_SCOPE");
  assert.throws(() => r0.assertResale("event-r0"), (error) => error.code === "RESALE_LAUNCH_DISABLED");
  assert.throws(() => r0.assertOfflineCheckin("event-r0"), (error) => error.code === "OFFLINE_CHECKIN_LAUNCH_DISABLED");

  const r2Disabled = new LaunchPolicy({ secureMode: true, stage: "R2", approvedEventIds: ["event-r2"] });
  assert.throws(() => r2Disabled.assertResale("event-r2"), /disabled/i);
  const r2Enabled = new LaunchPolicy({
    secureMode: true, stage: "R2", approvedEventIds: ["event-r2"], resaleEnabled: true, offlineCheckinEnabled: true,
  });
  assert.equal(r2Enabled.assertResale("event-r2"), true);
  assert.equal(r2Enabled.assertOfflineCheckin("event-r2"), true);
});

test("M8 launch policy is wired to purchase, resale and offline check-in mutations", () => {
  const src = (file) => fs.readFileSync(path.join(__dirname, "..", "src", file), "utf8");
  assert.match(src("services/ticket.service.js"), /launchPolicy\.assertEvent/);
  assert.match(src("services/marketplace.service.js"), /launchPolicy\.assertResale/);
  assert.match(src("services/checkin.service.js"), /launchPolicy\.assertOfflineCheckin/);
});
