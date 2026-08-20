const crypto = require("node:crypto");

function buildAccountRateLimitKey(req) {
  const ip = String(req.ip || req.socket?.remoteAddress || "unknown");
  const subject = String(req.body?.email || req.body?.token || req.path || "unknown").trim().toLowerCase();
  const subjectHash = crypto.createHash("sha256").update(subject).digest("hex").slice(0, 24);
  return `${ip}:${subjectHash}`;
}

module.exports = { buildAccountRateLimitKey };
