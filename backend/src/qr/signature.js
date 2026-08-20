const crypto = require("crypto");

function canonicalize(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function signPayload(payload, privateKey) {
  return crypto.sign(null, Buffer.from(canonicalize(payload)), privateKey).toString("base64url");
}

function verifySignedPayload(payload, signature, publicKey) {
  try {
    return crypto.verify(null, Buffer.from(canonicalize(payload)), publicKey, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}

module.exports = { canonicalize, signPayload, verifySignedPayload };
