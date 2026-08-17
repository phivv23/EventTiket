const crypto = require("crypto");
require("dotenv").config();

const ENCRYPTION_KEY = process.env.PII_ENCRYPTION_KEY || "vietticket_secure_pii_key_32bytes_2026";
// Ensure key is 32 bytes (256 bits)
const KEY_BUFFER = crypto.createHash("sha256").update(String(ENCRYPTION_KEY)).digest();
const ALGORITHM = "aes-256-gcm";

/**
 * Encrypt sensitive Personally Identifiable Information (PII) like Citizen ID / Phone
 * Format returned: iv_hex:auth_tag_hex:encrypted_hex
 * @param {string} text
 * @returns {string}
 */
function encryptPII(text) {
  if (!text || typeof text !== "string") return text;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY_BUFFER, iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");
  return `${iv.toString("hex")}:${authTag}:${encrypted}`;
}

/**
 * Decrypt sensitive PII
 * @param {string} encryptedText
 * @returns {string}
 */
function decryptPII(encryptedText) {
  if (!encryptedText || typeof encryptedText !== "string") return encryptedText;
  const parts = encryptedText.split(":");
  if (parts.length !== 3) {
    // If not encrypted in new format, return as-is for backward compatibility
    return encryptedText;
  }
  const [ivHex, authTagHex, encryptedData] = parts;
  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, KEY_BUFFER, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
    let decrypted = decipher.update(encryptedData, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch (err) {
    console.error("[PII Decryption Error]:", err.message);
    return encryptedText;
  }
}

/**
 * Mask PII for public display (e.g. 001201009988 -> 0012****9988)
 * @param {string} text
 * @returns {string}
 */
function maskPII(text) {
  if (!text || typeof text !== "string") return text;
  const clean = text.trim();
  if (clean.length <= 4) return "****";
  if (clean.length <= 8) return clean.slice(0, 2) + "****" + clean.slice(-2);
  return clean.slice(0, 4) + "****" + clean.slice(-4);
}

module.exports = {
  encryptPII,
  decryptPII,
  maskPII,
};
