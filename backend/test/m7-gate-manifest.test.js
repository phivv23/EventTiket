const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");

test("M7 machine-readable gate manifest covers every mandatory engineering and external boundary", () => {
  const { verifyGateManifest, REQUIRED_GATE_IDS } = require("../scripts/verify-m7-gates");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "quality", "m7-gates.json"), "utf8"));
  const result = verifyGateManifest(manifest, root);
  assert.equal(result.valid, true);
  assert.equal(result.total, REQUIRED_GATE_IDS.length);
  assert.ok(result.externalOpen > 0);
  assert.ok(manifest.gates.some((gate) => gate.id === "target-load" && gate.status === "NOT_RUN"));
});

test("M7 CI executes concurrency, bounded load and Redis readiness chaos", () => {
  const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "pilot-ci.yml"), "utf8");
  assert.match(workflow, /M7_INTEGRATION_DB/);
  assert.match(workflow, /m7-db-concurrency\.test\.js/);
  assert.match(workflow, /M7_LOAD_URL/);
  assert.match(workflow, /backend\/scripts\/m7-load\.js/);
  assert.match(workflow, /stop redis/);
  assert.match(workflow, /dependency_(?:timeout|unavailable)/);
  assert.match(workflow, /start redis/);
  assert.match(workflow, /verify-m7-gates/);
});
