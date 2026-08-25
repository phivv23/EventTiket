const fs = require("node:fs");
const path = require("node:path");
const { evaluateLaunchDecision } = require("../src/release/stopTheLine");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8"));
}

function evaluateFiles({ manifestPath, snapshotPath, gatesPath, eventId, now = new Date() }) {
  const manifest = readJson(manifestPath);
  const snapshot = readJson(snapshotPath);
  const gateManifest = readJson(gatesPath);
  const externalGates = Array.isArray(gateManifest.gates)
    ? gateManifest.gates.filter((gate) => gate.kind === "external")
    : null;
  return evaluateLaunchDecision({ manifest, snapshot, externalGates, eventId }, { now });
}

function main(argv = process.argv.slice(2)) {
  const [manifestPath, snapshotPath, eventId, gatesPath = path.resolve(__dirname, "../../quality/m8-launch-gates.json")] = argv;
  if (!manifestPath || !snapshotPath || !eventId) {
    throw new Error("Usage: node backend/scripts/evaluate-m8-launch.js <manifest.json> <snapshot.json> <eventId> [gates.json]");
  }
  const result = evaluateFiles({ manifestPath, snapshotPath, gatesPath, eventId });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.decision === "GO" ? 0 : 2;
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { evaluateFiles, main };
