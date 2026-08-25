const SENSITIVE_KEY = /^(authorization|cookie|set-cookie|password|password_hash|accessToken|refreshToken|token|tokenHash|secret|apiKey|api_key|checksumKey|checksum_key|privateKey|private_key|mnemonic|attendeeIdCard|idCard|cccd|phone|email)$/i;

function redactSensitive(value, depth = 0, seen = new WeakSet()) {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") return value.length > 2000 ? `${value.slice(0, 2000)}...[TRUNCATED]` : value;
  if (value instanceof Error) return { name: value.name, message: value.message, code: value.code };
  if (Buffer.isBuffer(value)) return `[BUFFER:${value.length}]`;
  if (typeof value !== "object") return String(value);
  if (depth >= 8) return "[MAX_DEPTH]";
  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => redactSensitive(item, depth + 1, seen));

  const redacted = {};
  for (const [key, item] of Object.entries(value).slice(0, 100)) {
    redacted[key] = SENSITIVE_KEY.test(key) ? "[REDACTED]" : redactSensitive(item, depth + 1, seen);
  }
  return redacted;
}

module.exports = { redactSensitive, SENSITIVE_KEY };
