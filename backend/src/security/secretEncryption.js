const crypto = require("crypto");

function keyFor(purpose) {
  const envName = "CREDENTIAL_ENCRYPTION_KEY";
  const value = process.env[envName];
  if (!value && (process.env.APP_MODE === "pilot" || process.env.APP_MODE === "production")) throw new Error(`${envName} is required`);
  return crypto.createHash("sha256").update(String(value || `development-${purpose}-key`)).digest();
}

function encryptSecret(value, purpose) {
  if (!value) return value;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFor(purpose), iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return `enc:v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${ciphertext.toString("base64url")}`;
}

function decryptSecret(value, purpose) {
  if (!value || !String(value).startsWith("enc:v1:")) return value;
  const [, , iv, tag, ciphertext] = String(value).split(":");
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor(purpose), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

module.exports = { encryptSecret, decryptSecret };
