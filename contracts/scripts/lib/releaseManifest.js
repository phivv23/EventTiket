const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("ethers");

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

function releaseDigest(manifest) {
  const unsigned = { ...manifest };
  delete unsigned.releaseId;
  return crypto.createHash("sha256").update(JSON.stringify(canonicalize(unsigned))).digest("hex");
}

async function buildReleaseManifest({ network, chainId, deployer, provider, contracts, roles = {}, createdAt = new Date().toISOString() }) {
  const entries = {};
  for (const [name, deployment] of Object.entries(contracts)) {
    const code = await provider.getCode(deployment.address);
    if (!code || code === "0x") throw new Error(`${name} has no deployed runtime bytecode`);
    entries[name] = {
      address: ethers.getAddress(deployment.address),
      deploymentBlock: Number(deployment.deploymentBlock),
      deploymentTxHash: deployment.deploymentTxHash,
      runtimeCodeHash: ethers.keccak256(code),
      abiHash: ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(canonicalize(deployment.abi)))),
    };
  }
  const manifest = {
    schemaVersion: 1,
    network,
    chainId: Number(chainId),
    createdAt,
    deployer: ethers.getAddress(deployer),
    roles: canonicalize(roles),
    contracts: entries,
  };
  manifest.releaseId = releaseDigest(manifest);
  return manifest;
}

function verifyReleaseManifest(manifest) {
  if (!manifest || manifest.releaseId !== releaseDigest(manifest)) throw new Error("Deployment manifest release ID is invalid");
  return true;
}

function writeImmutableManifest(target, manifest) {
  verifyReleaseManifest(manifest);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    fs.writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    if (error.code === "EEXIST") throw new Error(`Deployment manifest already exists: ${target}`);
    throw error;
  }
}

module.exports = { buildReleaseManifest, writeImmutableManifest, verifyReleaseManifest, releaseDigest };
