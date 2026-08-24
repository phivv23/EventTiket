const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  return value;
}

function manifestDigest(manifest) {
  const unsigned = { ...manifest };
  delete unsigned.releaseId;
  return crypto.createHash("sha256").update(JSON.stringify(canonicalize(unsigned))).digest("hex");
}

function loadDeploymentManifest(manifestPath, expectedReleaseId) {
  if (!manifestPath) throw new Error("DEPLOYMENT_MANIFEST_PATH is required");
  const absolutePath = path.resolve(manifestPath);
  const manifest = JSON.parse(fs.readFileSync(absolutePath, "utf8"));
  if (!manifest.releaseId || !manifest.chainId || !manifest.contracts) {
    throw new Error("Deployment manifest is incomplete");
  }
  if (manifest.releaseId !== manifestDigest(manifest)) throw new Error("Deployment manifest release ID is invalid");
  if (expectedReleaseId && manifest.releaseId !== expectedReleaseId) {
    throw new Error("Deployment manifest release ID mismatch");
  }
  return Object.freeze(manifest);
}

module.exports = { loadDeploymentManifest, manifestDigest };
