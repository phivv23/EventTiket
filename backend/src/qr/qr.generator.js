const crypto = require("crypto");
const redis = require("../config/redis");
require("dotenv").config();

const QR_SECRET = process.env.QR_SIGNING_SECRET || "default_qr_secret_key_2026";
const TIME_SLOT_SECONDS = 15; // Rotates every 15s

/**
 * Generate a dynamic signed QR payload
 * @param {string} ticketId
 * @param {string} ticketCode
 */
async function generateDynamicQRPayload(ticketId, ticketCode) {
  const currentTimestamp = Math.floor(Date.now() / 1000);
  const timeSlot = Math.floor(currentTimestamp / TIME_SLOT_SECONDS);
  const nonce = crypto.randomBytes(8).toString("hex");

  // Signature = HMAC-SHA256(ticketId + timeSlot + nonce, SECRET)
  const dataToSign = `${ticketId}:${ticketCode}:${timeSlot}:${nonce}`;
  const signature = crypto.createHmac("sha256", QR_SECRET).update(dataToSign).digest("hex");

  // Save session nonce in Redis with TTL 60s (handles 1-slot boundary grace window)
  await redis.set(`qr:nonce:${ticketId}:${nonce}`, "1", "EX", 60);

  const payload = {
    t: ticketId,
    c: ticketCode,
    s: timeSlot,
    n: nonce,
    sig: signature,
  };

  return {
    qrString: JSON.stringify(payload),
    expiresIn: TIME_SLOT_SECONDS - (currentTimestamp % TIME_SLOT_SECONDS),
    timeSlot,
    nonce,
  };
}

/**
 * Verify a scanned dynamic QR payload
 * @param {object} payload { t, c, s, n, sig }
 */
async function verifyDynamicQRPayload(payload) {
  if (!payload || typeof payload !== "object") {
    return { valid: false, reason: "Invalid QR data format" };
  }

  const { t: ticketId, c: ticketCode, s: timeSlot, n: nonce, sig: signature } = payload;

  if (!ticketId || !ticketCode || timeSlot === undefined || !nonce || !signature) {
    return { valid: false, reason: "Missing required QR fields" };
  }

  const currentTimestamp = Math.floor(Date.now() / 1000);
  const currentSlot = Math.floor(currentTimestamp / TIME_SLOT_SECONDS);

  // Allow current slot or previous slot (to handle boundary scan delays)
  if (Math.abs(currentSlot - Number(timeSlot)) > 1) {
    return { valid: false, reason: "QR Code expired" };
  }

  // Verify HMAC signature
  const dataToSign = `${ticketId}:${ticketCode}:${timeSlot}:${nonce}`;
  const expectedSignature = crypto.createHmac("sha256", QR_SECRET).update(dataToSign).digest("hex");

  if (signature !== expectedSignature) {
    return { valid: false, reason: "Invalid QR cryptographic signature" };
  }

  // Consume nonce atomically from Redis (single-use replay protection)
  const consumed = await redis.del(`qr:nonce:${ticketId}:${nonce}`);
  if (!consumed || consumed === 0) {
    return { valid: false, reason: "QR code already used, expired or invalidated" };
  }

  return { valid: true, ticketId, ticketCode };
}

module.exports = {
  generateDynamicQRPayload,
  verifyDynamicQRPayload,
};
