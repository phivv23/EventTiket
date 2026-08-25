const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");

test("M8 machine-readable manifest preserves every external blocker", () => {
  const { verifyM8GateManifest, REQUIRED_M8_GATE_IDS } = require("../scripts/verify-m8-gates");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "quality", "m8-launch-gates.json"), "utf8"));
  const result = verifyM8GateManifest(manifest, root);
  assert.equal(result.valid, true);
  assert.equal(result.total, REQUIRED_M8_GATE_IDS.length);
  assert.equal(result.externalOpen, 11);
  assert.equal(result.commercialDecision, "NO_GO");
  assert.equal(manifest.gates.some((gate) => gate.kind === "external" && gate.status === "PASS"), false);
});

test("M8 CI verifies launch gates and exercises launch-policy regressions", () => {
  const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "pilot-ci.yml"), "utf8");
  assert.match(workflow, /verify-m8-gates/);
  assert.match(workflow, /m8-launch-policy\.test\.js/);
  assert.match(workflow, /m8-stop-the-line\.test\.js/);
  assert.match(workflow, /LAUNCH_STAGE/);
  assert.match(workflow, /PILOT_EVENT_IDS/);
});

test("M8 deployment and operator contracts fail closed before Go/No-Go", () => {
  const env = fs.readFileSync(path.join(root, ".env.example"), "utf8");
  const compose = fs.readFileSync(path.join(root, "docker-compose.prod.yml"), "utf8");
  const runbook = fs.readFileSync(path.join(root, "docs", "M8_REHEARSAL_RUNBOOK.md"), "utf8");
  for (const key of [
    "LAUNCH_STAGE",
    "PILOT_EVENT_IDS",
    "PAYOS_ENVIRONMENT",
    "ENABLE_RESALE",
    "ENABLE_OFFLINE_CHECKIN",
    "LAUNCH_MUTATIONS_ENABLED",
  ]) {
    assert.match(env, new RegExp(`^${key}=`, "m"), key);
    assert.match(compose, new RegExp(`${key}:`), key);
    assert.match(runbook, new RegExp(`\\b${key}\\b`), key);
  }
  assert.match(env, /^LAUNCH_MUTATIONS_ENABLED=false$/m);
  assert.match(runbook, /exit code 2/i);
  assert.match(runbook, /NO_GO/);
});
