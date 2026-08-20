const crypto = require("crypto");
require("dotenv").config();

/**
 * Verify VNPay IPN signature (HMAC-SHA512)
 * VNPay sends query params including vnp_SecureHash.
 * We recompute the hash from all other vnp_* params sorted alphabetically.
 */
function verifyVNPaySignature(vnpParams) {
  const secretKey = process.env.VNPAY_HASH_SECRET;
  if (!secretKey) {
    throw new Error("VNPAY_HASH_SECRET is not configured");
  }

  const secureHash = vnpParams["vnp_SecureHash"];
  if (!secureHash) {
    return false;
  }

  // Remove hash-related fields before computing
  const params = { ...vnpParams };
  delete params["vnp_SecureHash"];
  delete params["vnp_SecureHashType"];

  // Sort params alphabetically and build query string
  const sortedKeys = Object.keys(params).sort();
  const signData = sortedKeys
    .map((key) => `${key}=${encodeURIComponent(params[key])}`)
    .join("&");

  const hmac = crypto.createHmac("sha512", secretKey);
  const computed = hmac.update(Buffer.from(signData, "utf-8")).digest("hex");

  return crypto.timingSafeEqual(
    Buffer.from(computed, "hex"),
    Buffer.from(secureHash, "hex")
  );
}

/**
 * Verify generic webhook signature (HMAC-SHA256)
 * Used for VietQR or custom payment webhook callbacks.
 * Expects the caller to pass the raw body string and the received signature.
 */
function verifyWebhookHMAC(rawBodyString, receivedSignature, secret) {
  if (!secret || !receivedSignature) {
    return false;
  }

  const computed = crypto
    .createHmac("sha256", secret)
    .update(rawBodyString, "utf-8")
    .digest("hex");

  try {
    return crypto.timingSafeEqual(
      Buffer.from(computed, "hex"),
      Buffer.from(receivedSignature, "hex")
    );
  } catch {
    return false;
  }
}

module.exports = {
  verifyVNPaySignature,
  verifyWebhookHMAC,
};
