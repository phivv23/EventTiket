const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("M6 lifecycle stops readiness before startup and during drain", async () => {
  const { RuntimeLifecycle, createReadinessCheck } = require("../src/observability/readiness");
  const lifecycle = new RuntimeLifecycle();
  const pool = { async query() { return [[{ version: "012_m6_production_observability.sql" }]]; } };
  const redis = { async ping() { return "PONG"; } };
  const check = createReadinessCheck({ pool, redis, lifecycle, expectedSchemaVersion: "012_m6_production_observability.sql" });

  assert.deepEqual(await check(), { ready: false, reason: "starting" });
  lifecycle.markReady();
  assert.deepEqual(await check(), { ready: true, reason: null });
  lifecycle.beginDrain();
  assert.deepEqual(await check(), { ready: false, reason: "draining" });
});

test("M6 readiness fails closed for stale schema or dependency failure without leaking errors", async () => {
  const { RuntimeLifecycle, createReadinessCheck } = require("../src/observability/readiness");
  const lifecycle = new RuntimeLifecycle();
  lifecycle.markReady();
  const stale = createReadinessCheck({
    pool: { async query() { return [[{ version: "011_m5_marketplace_settlement.sql" }]]; } },
    redis: { async ping() { return "PONG"; } }, lifecycle,
    expectedSchemaVersion: "012_m6_production_observability.sql",
  });
  assert.deepEqual(await stale(), { ready: false, reason: "schema_not_ready" });

  const unavailable = createReadinessCheck({
    pool: { async query() { throw new Error("mysql://root:secret@private-host"); } },
    redis: { async ping() { return "PONG"; } }, lifecycle,
    expectedSchemaVersion: "012_m6_production_observability.sql",
  });
  const result = await unavailable();
  assert.deepEqual(result, { ready: false, reason: "dependency_unavailable" });
  assert.doesNotMatch(JSON.stringify(result), /secret|private-host/);
});

test("M6 migration makes security audit records immutable and verifier requires migration 012", () => {
  const migration = fs.readFileSync(path.resolve(__dirname, "../../database/migrations/012_m6_production_observability.sql"), "utf8");
  assert.match(migration, /block_audit_logs_update/);
  assert.match(migration, /BEFORE UPDATE ON `audit_logs`/);
  assert.match(migration, /block_audit_logs_delete/);
  assert.match(migration, /BEFORE DELETE ON `audit_logs`/);
  const verifier = fs.readFileSync(path.resolve(__dirname, "../../database/scripts/verifyMigration.js"), "utf8");
  assert.match(verifier, /appliedCount < 12/);
  assert.match(verifier, /audit_logs.*immutable/i);
});

test("M6 public liveness and readiness are separate and shutdown drains before close", () => {
  const app = fs.readFileSync(path.resolve(__dirname, "../src/app.js"), "utf8");
  const server = fs.readFileSync(path.resolve(__dirname, "../src/server.js"), "utf8");
  assert.match(app, /app\.get\("\/live"/);
  assert.match(app, /createReadinessCheck/);
  assert.match(server, /runtimeLifecycle\.markReady\(\)/);
  assert.match(server, /runtimeLifecycle\.beginDrain\(\)/);
});
