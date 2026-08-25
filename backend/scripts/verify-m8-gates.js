const fs = require("node:fs");
const path = require("node:path");

const REQUIRED_M8_GATE_IDS = Object.freeze([
  "launch-policy", "stop-the-line", "m7-regression", "production-smoke",
  "m7-release-ci", "payos-r0", "fuji-r0", "physical-gates", "incident-drill",
  "managed-pitr-rollback", "alert-oncall", "r1-capacity", "independent-reviews",
  "legal-merchant", "r0-go-no-go",
]);

function verifyM8GateManifest(manifest, rootDir) {
  if (!manifest || manifest.milestone !== "M8" || !Array.isArray(manifest.gates)) {
    throw new Error("M8 launch-gate manifest is invalid");
  }
  const ids = manifest.gates.map((gate) => gate.id);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  const missing = REQUIRED_M8_GATE_IDS.filter((id) => !ids.includes(id));
  const unexpected = ids.filter((id) => !REQUIRED_M8_GATE_IDS.includes(id));
  if (duplicates.length || missing.length || unexpected.length) {
    throw new Error(`Invalid M8 gate inventory; duplicate=${[...new Set(duplicates)]}; missing=${missing}; unexpected=${unexpected}`);
  }
  for (const gate of manifest.gates) {
    if (gate.kind === "automated") {
      if (gate.status !== "AUTOMATED" || !Array.isArray(gate.evidence) || gate.evidence.length === 0) {
        throw new Error(`Automated M8 gate ${gate.id} requires repository evidence`);
      }
      for (const evidence of gate.evidence) {
        if (!fs.existsSync(path.resolve(rootDir, String(evidence).split("#", 1)[0]))) {
          throw new Error(`Missing M8 evidence for ${gate.id}: ${evidence}`);
        }
      }
    } else if (gate.kind === "external") {
      if (!["NOT_RUN", "OPEN", "FAILED"].includes(gate.status)) {
        throw new Error(`External M8 gate ${gate.id} cannot be closed by repository automation`);
      }
    } else {
      throw new Error(`Unknown M8 gate kind for ${gate.id}`);
    }
  }
  const externalOpen = manifest.gates.filter((gate) => gate.kind === "external" && gate.status !== "PASS").length;
  const commercialDecision = externalOpen === 0 ? "GO" : "NO_GO";
  if (manifest.commercialDecision !== commercialDecision) {
    throw new Error(`M8 commercial decision must be ${commercialDecision}`);
  }
  return { valid: true, total: manifest.gates.length, externalOpen, commercialDecision };
}

function main() {
  const root = path.resolve(__dirname, "../..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "quality", "m8-launch-gates.json"), "utf8"));
  process.stdout.write(`${JSON.stringify(verifyM8GateManifest(manifest, root))}\n`);
}

if (require.main === module) main();

module.exports = { REQUIRED_M8_GATE_IDS, verifyM8GateManifest };
