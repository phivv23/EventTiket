const REQUIRED_SNAPSHOT_FIELDS = Object.freeze([
  "collectedAt",
  "readiness",
  "duplicatePayments",
  "duplicateMints",
  "duplicateCheckins",
  "ledgerImbalances",
  "paymentMismatches",
  "blockchainCircuitOpen",
  "criticalOperationalIssues",
  "restoreVerified",
]);

const NUMERIC_STOP_RULES = Object.freeze([
  ["duplicatePayments", "DUPLICATE_PAYMENT"],
  ["duplicateMints", "DUPLICATE_MINT"],
  ["duplicateCheckins", "DUPLICATE_CHECKIN"],
  ["ledgerImbalances", "LEDGER_IMBALANCE"],
  ["paymentMismatches", "PAYMENT_MISMATCH"],
  ["blockchainCircuitOpen", "BLOCKCHAIN_CIRCUIT_OPEN"],
  ["criticalOperationalIssues", "CRITICAL_OPERATIONAL_ISSUE"],
]);

function reason(code, field, observed) {
  return { code, field, observed };
}

function evaluateStopTheLine(snapshot, { now = new Date(), maxAgeMs = 5 * 60 * 1000 } = {}) {
  const evidence = snapshot && typeof snapshot === "object" ? snapshot : {};
  const reasons = [];
  const missing = REQUIRED_SNAPSHOT_FIELDS.filter((field) => evidence[field] === undefined || evidence[field] === null || evidence[field] === "");
  if (missing.length) reasons.push(reason("EVIDENCE_INCOMPLETE", "snapshot", missing));

  const collectedAtMs = new Date(evidence.collectedAt).getTime();
  const ageMs = now.getTime() - collectedAtMs;
  if (!Number.isFinite(collectedAtMs) || ageMs < 0) {
    reasons.push(reason("EVIDENCE_TIME_INVALID", "collectedAt", evidence.collectedAt));
  } else if (ageMs > maxAgeMs) {
    reasons.push(reason("EVIDENCE_STALE", "collectedAt", evidence.collectedAt));
  }

  if (evidence.readiness === false) reasons.push(reason("READINESS_FAILED", "readiness", false));
  if (evidence.restoreVerified === false) reasons.push(reason("RESTORE_UNVERIFIED", "restoreVerified", false));
  for (const [field, code] of NUMERIC_STOP_RULES) {
    const value = Number(evidence[field]);
    if (evidence[field] !== undefined && (!Number.isFinite(value) || value < 0)) {
      reasons.push(reason("EVIDENCE_INVALID", field, evidence[field]));
    } else if (value > 0) {
      reasons.push(reason(code, field, value));
    }
  }

  return {
    decision: reasons.length ? "NO_GO" : "GO",
    stop: reasons.length > 0,
    reasons,
    collectedAt: evidence.collectedAt || null,
  };
}

function evaluateLaunchDecision({ manifest, eventId, snapshot, externalGates }, options = {}) {
  const launch = manifest && typeof manifest === "object" ? manifest : {};
  const reasons = [];
  const requiredOwners = ["releaseId", "stage", "incidentCommander", "rollbackOwner", "supportOwner", "approver", "evidenceRevision"];
  const manifestMissing = requiredOwners.filter((field) => !String(launch[field] || "").trim());
  if (!Array.isArray(launch.approvedEventIds) || launch.approvedEventIds.length === 0) manifestMissing.push("approvedEventIds");
  if (manifestMissing.length || !new Set(["R0", "R1", "R2"]).has(launch.stage)) {
    reasons.push(reason("MANIFEST_INCOMPLETE", "manifest", manifestMissing));
  }
  if (!Array.isArray(launch.approvedEventIds) || !launch.approvedEventIds.includes(eventId)) {
    reasons.push(reason("EVENT_OUTSIDE_MANIFEST", "eventId", eventId));
  }
  const openGates = Array.isArray(externalGates)
    ? externalGates.filter((gate) => gate?.status !== "PASS").map((gate) => gate?.id || "unknown")
    : ["externalGates"];
  if (!Array.isArray(externalGates) || externalGates.length === 0 || openGates.length) {
    reasons.push(reason("EXTERNAL_GATE_OPEN", "externalGates", openGates));
  }
  const operational = evaluateStopTheLine(snapshot, options);
  reasons.push(...operational.reasons);
  return {
    decision: reasons.length ? "NO_GO" : "GO",
    stop: reasons.length > 0,
    stage: launch.stage || null,
    releaseId: launch.releaseId || null,
    eventId: eventId || null,
    reasons,
  };
}

module.exports = { REQUIRED_SNAPSHOT_FIELDS, evaluateStopTheLine, evaluateLaunchDecision };
