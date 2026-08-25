const fs = require("node:fs");
const path = require("node:path");

const DIGEST_IMAGE = /^[a-z0-9][a-z0-9./:_-]*@sha256:[0-9a-f]{64}$/i;
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9.-]{0,61}[a-z0-9])?$/;

function required(value, label) {
  if (!value) throw new Error(`${label} is required`);
  return String(value);
}

function renderProductionManifest(options) {
  const backendImage = required(options.backendImage, "backendImage");
  const frontendImage = required(options.frontendImage, "frontendImage");
  if (!DIGEST_IMAGE.test(backendImage) || !DIGEST_IMAGE.test(frontendImage)) throw new Error("Production images must be pinned by sha256 digest");
  const releaseId = required(options.releaseId, "releaseId");
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(releaseId)) throw new Error("releaseId must be a lowercase Kubernetes label");
  const slot = required(options.slot, "slot");
  if (!new Set(["blue", "green"]).has(slot)) throw new Error("slot must be blue or green");
  const host = required(options.host, "host");
  if (!DNS_LABEL.test(host)) throw new Error("host must be a valid DNS name");
  const tlsSecret = required(options.tlsSecret, "tlsSecret");
  if (!/^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/.test(tlsSecret)) throw new Error("tlsSecret must be a Kubernetes name");

  const template = fs.readFileSync(path.join(__dirname, "workloads.yaml.tpl"), "utf8");
  return template
    .replaceAll("__BACKEND_IMAGE__", backendImage)
    .replaceAll("__FRONTEND_IMAGE__", frontendImage)
    .replaceAll("__RELEASE_ID__", releaseId)
    .replaceAll("__SLOT__", slot)
    .replaceAll("__HOST__", host)
    .replaceAll("__TLS_SECRET__", tlsSecret);
}

if (require.main === module) {
  try {
    process.stdout.write(renderProductionManifest({
      backendImage: process.env.BACKEND_IMAGE,
      frontendImage: process.env.FRONTEND_IMAGE,
      releaseId: process.env.RELEASE_ID,
      slot: process.env.RELEASE_SLOT,
      host: process.env.PRODUCTION_HOST,
      tlsSecret: process.env.TLS_SECRET_NAME,
    }));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { renderProductionManifest, DIGEST_IMAGE };
