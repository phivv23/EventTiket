const crypto = require("crypto");
const redis = require("../config/redis");
const { validateRuntimeConfig } = require("../config/runtime");
const { signPayload, verifySignedPayload } = require("./signature");

const runtime = validateRuntimeConfig(process.env);
const TIME_SLOT_SECONDS = 15;
let privateKey = runtime.qrPrivateKey;
let publicKey = runtime.qrPublicKey;
if (!privateKey || !publicKey) {
  const pair = crypto.generateKeyPairSync("ed25519");
  privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" });
  publicKey = pair.publicKey.export({ type: "spki", format: "pem" });
}

function getPublicKeyInfo() {
  return { algorithm: "Ed25519", keyVersion: runtime.qrKeyVersion, publicKey };
}

async function generateDynamicQRPayload(ticketId, ticketCode, eventId, scope = { gates: ["*"] }) {
  const currentTimestamp = Math.floor(Date.now() / 1000);
  const payload = {
    ticketId, ticketCode, eventId,
    slot: Math.floor(currentTimestamp / TIME_SLOT_SECONDS),
    nonce: crypto.randomBytes(16).toString("hex"),
    keyVersion: runtime.qrKeyVersion,
    scope: { eventId, gates: Array.isArray(scope.gates) && scope.gates.length ? scope.gates : ["*"] },
  };
  const signature = signPayload(payload, privateKey);
  await redis.set(`qr:nonce:${ticketId}:${payload.nonce}`, "1", "EX", 60);
  return { qrString: JSON.stringify({ ...payload, signature }), expiresIn: TIME_SLOT_SECONDS - (currentTimestamp % TIME_SLOT_SECONDS), ...payload, signature };
}

async function verifyDynamicQRPayload(input, { consumeNonce = true, allowExpired = false, atTime = new Date(), gateId = null } = {}) {
  if (!input || typeof input !== "object") return { valid: false, reason: "Invalid QR data format", reasonCode: "QR_FORMAT_INVALID" };
  const { signature, ...payload } = input;
  const { ticketId, ticketCode, eventId, slot, nonce, keyVersion, scope } = payload;
  if (!ticketId || !ticketCode || !eventId || slot === undefined || !nonce || !keyVersion || !scope || !signature) return { valid: false, reason: "Missing required QR fields", reasonCode: "QR_FIELDS_MISSING" };
  if (keyVersion !== runtime.qrKeyVersion) return { valid: false, reason: "Unknown QR signing key", reasonCode: "QR_KEY_UNKNOWN" };
  if (!verifySignedPayload(payload, signature, publicKey)) return { valid: false, reason: "Invalid QR cryptographic signature", reasonCode: "QR_SIGNATURE_INVALID" };
  if (scope.eventId !== eventId || !Array.isArray(scope.gates) || (gateId && !scope.gates.includes("*") && !scope.gates.includes(gateId))) {
    return { valid: false, reason: "QR is outside its event or gate scope", reasonCode: "QR_SCOPE_MISMATCH" };
  }
  const referenceTime = new Date(atTime).getTime();
  const currentSlot = Math.floor(referenceTime / 1000 / TIME_SLOT_SECONDS);
  if (!Number.isFinite(referenceTime) || (!allowExpired && Math.abs(currentSlot - Number(slot)) > 1)) return { valid: false, reason: "QR Code expired", reasonCode: "QR_EXPIRED" };
  if (consumeNonce) {
    const consumed = await redis.del(`qr:nonce:${ticketId}:${nonce}`);
    if (!consumed) return { valid: false, reason: "QR code already used, expired or invalidated", reasonCode: "QR_REPLAYED" };
  }
  return { valid: true, ticketId, ticketCode, eventId, scope };
}

function signOfflineCatalog(catalog) {
  const payload = { ...catalog, keyVersion: runtime.qrKeyVersion };
  return { ...payload, signature: signPayload(payload, privateKey) };
}

module.exports = { generateDynamicQRPayload, verifyDynamicQRPayload, signOfflineCatalog, getPublicKeyInfo };
