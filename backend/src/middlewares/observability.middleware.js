const crypto = require("node:crypto");

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createObservabilityGuard({ secureMode, token }) {
  return (req, res, next) => {
    if (!secureMode) return next();
    const header = req.get("authorization") || "";
    const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!safeEqual(supplied, token)) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    return next();
  };
}

module.exports = { createObservabilityGuard, safeEqual };
