const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const NOW = new Date("2026-08-25T14:00:00.000Z");

function cleanSnapshot(overrides = {}) {
  return {
    collectedAt: NOW.toISOString(),
    readiness: true,
    duplicatePayments: 0,
    duplicateMints: 0,
    duplicateCheckins: 0,
    ledgerImbalances: 0,
    paymentMismatches: 0,
    blockchainCircuitOpen: 0,
    criticalOperationalIssues: 0,
    restoreVerified: true,
    ...overrides,
  };
}

test("M8 clean operational snapshot is eligible to continue", () => {
  const { evaluateStopTheLine } = require("../src/release/stopTheLine");
  assert.deepEqual(evaluateStopTheLine(cleanSnapshot(), { now: NOW }), {
    decision: "GO",
    stop: false,
    reasons: [],
    collectedAt: NOW.toISOString(),
  });
});

test("M8 every commercial invariant breach stops the line", () => {
  const { evaluateStopTheLine } = require("../src/release/stopTheLine");
  const hazards = [
    ["readiness", false, "READINESS_FAILED"],
    ["duplicatePayments", 1, "DUPLICATE_PAYMENT"],
    ["duplicateMints", 1, "DUPLICATE_MINT"],
    ["duplicateCheckins", 1, "DUPLICATE_CHECKIN"],
    ["ledgerImbalances", 1, "LEDGER_IMBALANCE"],
    ["paymentMismatches", 1, "PAYMENT_MISMATCH"],
    ["blockchainCircuitOpen", 1, "BLOCKCHAIN_CIRCUIT_OPEN"],
    ["criticalOperationalIssues", 1, "CRITICAL_OPERATIONAL_ISSUE"],
    ["restoreVerified", false, "RESTORE_UNVERIFIED"],
  ];
  for (const [field, value, code] of hazards) {
    const result = evaluateStopTheLine(cleanSnapshot({ [field]: value }), { now: NOW });
    assert.equal(result.decision, "NO_GO", field);
    assert.equal(result.stop, true, field);
    assert.ok(result.reasons.some((reason) => reason.code === code), field);
  }
});

test("M8 missing or stale evidence fails closed", () => {
  const { evaluateStopTheLine } = require("../src/release/stopTheLine");
  const missing = cleanSnapshot();
  delete missing.duplicateMints;
  assert.ok(evaluateStopTheLine(missing, { now: NOW }).reasons.some((reason) => reason.code === "EVIDENCE_INCOMPLETE"));
  const stale = cleanSnapshot({ collectedAt: "2026-08-25T13:40:00.000Z" });
  assert.ok(evaluateStopTheLine(stale, { now: NOW, maxAgeMs: 5 * 60 * 1000 }).reasons.some((reason) => reason.code === "EVIDENCE_STALE"));
});

test("M8 Go/No-Go requires named owners, scoped event and all external evidence", () => {
  const { evaluateLaunchDecision } = require("../src/release/stopTheLine");
  const manifest = {
    releaseId: "release-m8",
    stage: "R0",
    approvedEventIds: ["event-r0"],
    incidentCommander: "ops-1",
    rollbackOwner: "ops-2",
    supportOwner: "support-1",
    approver: "approver-1",
    evidenceRevision: "rev-1",
  };
  const passGates = [{ id: "payos-r0", status: "PASS" }, { id: "physical-gate", status: "PASS" }];
  assert.equal(evaluateLaunchDecision({ manifest, eventId: "event-r0", snapshot: cleanSnapshot(), externalGates: passGates }, { now: NOW }).decision, "GO");
  const blocked = evaluateLaunchDecision({
    manifest: { ...manifest, rollbackOwner: "" },
    eventId: "event-other",
    snapshot: cleanSnapshot(),
    externalGates: [{ id: "payos-r0", status: "NOT_RUN" }],
  }, { now: NOW });
  assert.equal(blocked.decision, "NO_GO");
  assert.deepEqual(new Set(blocked.reasons.map((reason) => reason.code)), new Set(["MANIFEST_INCOMPLETE", "EVENT_OUTSIDE_MANIFEST", "EXTERNAL_GATE_OPEN"]));
});

test("M8 rehearsal decision can be evaluated from auditable JSON files", () => {
  const { evaluateFiles } = require("../scripts/evaluate-m8-launch");
  const root = path.resolve(__dirname, "../..");
  const result = evaluateFiles({
    manifestPath: path.join(root, "quality", "m8-rehearsal-manifest.example.json"),
    snapshotPath: path.join(root, "quality", "m8-operational-snapshot.example.json"),
    gatesPath: path.join(root, "quality", "m8-launch-gates.json"),
    eventId: "replace-with-approved-event-id",
    now: NOW,
  });
  assert.equal(result.decision, "NO_GO");
  assert.ok(result.reasons.some((reason) => reason.code === "EXTERNAL_GATE_OPEN"));
});
