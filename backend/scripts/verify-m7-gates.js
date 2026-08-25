const fs = require("node:fs");
const path = require("node:path");

const REQUIRED_GATE_IDS = Object.freeze([
  "auth-security",
  "payment-replay",
  "inventory-concurrency",
  "worker-recovery",
  "scanner-conflict",
  "resale-race",
  "redis-readiness-chaos",
  "capacity-smoke",
  "restore-rollback",
  "payos-e2e",
  "fuji-app-e2e",
  "physical-gates",
  "managed-db-failover",
  "managed-redis-failover",
  "target-alerting",
  "target-load",
  "independent-pentest",
  "router-advisory",
]);

function verifyGateManifest(manifest, rootDir) {
  if (!manifest || !Array.isArray(manifest.gates)) {
    throw new Error("M7 gate manifest must contain a gates array");
  }

  const ids = manifest.gates.map((gate) => gate.id);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicates.length > 0) {
    throw new Error(`Duplicate M7 gate ids: ${[...new Set(duplicates)].join(", ")}`);
  }

  const missing = REQUIRED_GATE_IDS.filter((id) => !ids.includes(id));
  const unexpected = ids.filter((id) => !REQUIRED_GATE_IDS.includes(id));
  if (missing.length > 0 || unexpected.length > 0) {
    throw new Error(`Invalid M7 gate inventory; missing=${missing.join(",") || "none"}; unexpected=${unexpected.join(",") || "none"}`);
  }

  for (const gate of manifest.gates) {
    if (gate.kind === "automated") {
      if (gate.status !== "AUTOMATED" || !Array.isArray(gate.evidence) || gate.evidence.length === 0) {
        throw new Error(`Automated M7 gate ${gate.id} must declare repository evidence`);
      }
      for (const evidence of gate.evidence) {
        const file = String(evidence).split("#", 1)[0];
        if (!file || !fs.existsSync(path.resolve(rootDir, file))) {
          throw new Error(`Missing evidence for M7 gate ${gate.id}: ${evidence}`);
        }
      }
    } else if (gate.kind === "external") {
      if (!["NOT_RUN", "OPEN"].includes(gate.status)) {
        throw new Error(`External M7 gate ${gate.id} cannot be marked complete by repository automation`);
      }
    } else {
      throw new Error(`Unknown M7 gate kind for ${gate.id}`);
    }
  }

  return {
    valid: true,
    total: manifest.gates.length,
    automated: manifest.gates.filter((gate) => gate.kind === "automated").length,
    externalOpen: manifest.gates.filter((gate) => gate.kind === "external" && gate.status !== "PASS").length,
  };
}

function main() {
  const root = path.resolve(__dirname, "../..");
  const manifestPath = path.join(root, "quality", "m7-gates.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  process.stdout.write(`${JSON.stringify(verifyGateManifest(manifest, root))}\n`);
}

if (require.main === module) {
  main();
}

module.exports = { REQUIRED_GATE_IDS, verifyGateManifest };
