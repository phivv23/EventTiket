const crypto = require("node:crypto");

function hashOneTimeToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function issueOneTimeToken() {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashOneTimeToken(rawToken) };
}

module.exports = { issueOneTimeToken, hashOneTimeToken };
