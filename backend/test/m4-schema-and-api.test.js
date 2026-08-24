const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("M4 migration persists device keys, catalog evidence, scan attempts and conflicts", () => {
  const migration = fs.readFileSync(path.join(__dirname, "..", "..", "database", "migrations", "010_m4_checkin_security.sql"), "utf8");
  for (const field of ["public_key_pem", "revoked_at", "last_sequence", "offline_catalogs", "catalog_hash", "checkin_attempts", "correlation_id", "qr_hash", "device_signature", "catalog_revision"]) {
    assert.match(migration, new RegExp(field));
  }
  assert.match(migration, /uq_checkin_scan_id/);
  assert.match(migration, /CHECKIN_CONFLICT/);
  for (const m3IssueType of ["CHAIN_TX_DROPPED", "CHAIN_REORG", "CHAIN_CIRCUIT", "RELAYER_LOW_BALANCE", "RELEASE_MISMATCH"]) {
    assert.match(migration, new RegExp(m3IssueType), `M4 migration must preserve M3 issue type ${m3IssueType}`);
  }
});

test("M4 API exposes provisioning, revocation and exact-device scan contracts", () => {
  const routes = fs.readFileSync(path.join(__dirname, "..", "src", "routes", "checkin.routes.js"), "utf8");
  const validators = fs.readFileSync(path.join(__dirname, "..", "src", "validators", "schemas.js"), "utf8");
  assert.match(routes, /devices\/provision/);
  assert.match(routes, /devices\/:deviceId\/revoke/);
  assert.match(routes, /assignments/);
  for (const field of ["scanId", "deviceId", "catalog", "deviceSignature", "sequence", "qrHash"]) {
    assert.match(validators, new RegExp(field));
  }
});

test("M4 Prometheus metrics expose conflicts, rejects and stale processing attempts", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  for (const metric of [
    "vietticket_checkin_conflicts_open",
    "vietticket_checkin_rejected_total",
    "vietticket_checkin_processing_stale",
  ]) {
    assert.match(app, new RegExp(metric));
  }
});
