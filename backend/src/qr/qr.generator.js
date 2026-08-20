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

async function generateDynamicQRPayload(ticketId, ticketCode, eventId) {
  const currentTimestamp = Math.floor(Date.now() / 1000);
  const payload = {
    ticketId, ticketCode, eventId,
    slot: Math.floor(currentTimestamp / TIME_SLOT_SECONDS),
    nonce: crypto.randomBytes(16).toString("hex"),
    keyVersion: runtime.qrKeyVersion,
  };
  const signature = signPayload(payload, privateKey);
  await redis.set(`qr:nonce:${ticketId}:${payload.nonce}`, "1", "EX", 60);
  return { qrString: JSON.stringify({ ...payload, signature }), expiresIn: TIME_SLOT_SECONDS - (currentTimestamp % TIME_SLOT_SECONDS), ...payload, signature };
}

async function verifyDynamicQRPayload(input, { consumeNonce = true, allowExpired = false } = {}) {
  if (!input || typeof input !== "object") return { valid: false, reason: "Invalid QR data format" };
  const { signature, ...payload } = input;
  const { ticketId, ticketCode, eventId, slot, nonce, keyVersion } = payload;
  if (!ticketId || !ticketCode || !eventId || slot === undefined || !nonce || !keyVersion || !signature) return { valid: false, reason: "Missing required QR fields" };
  if (keyVersion !== runtime.qrKeyVersion) return { valid: false, reason: "Unknown QR signing key" };
  const currentSlot = Math.floor(Date.now() / 1000 / TIME_SLOT_SECONDS);
  if (!allowExpired && Math.abs(currentSlot - Number(slot)) > 1) return { valid: false, reason: "QR Code expired" };
  if (!verifySignedPayload(payload, signature, publicKey)) return { valid: false, reason: "Invalid QR cryptographic signature" };
  if (consumeNonce) {
    const consumed = await redis.del(`qr:nonce:${ticketId}:${nonce}`);
    if (!consumed) return { valid: false, reason: "QR code already used, expired or invalidated" };
  }
  return { valid: true, ticketId, ticketCode, eventId };
}

function signOfflineCatalog(catalog) {
  const payload = { ...catalog, keyVersion: runtime.qrKeyVersion };
  return { ...payload, signature: signPayload(payload, privateKey) };
}

module.exports = { generateDynamicQRPayload, verifyDynamicQRPayload, signOfflineCatalog, getPublicKeyInfo };
