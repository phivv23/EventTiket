const APP_MODES = new Set(["development", "pilot", "production", "test"]);

const REQUIRED_SECURE_KEYS = [
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET",
  "PII_ENCRYPTION_KEY",
  "CREDENTIAL_ENCRYPTION_KEY",
  "QR_PRIVATE_KEY",
  "QR_PUBLIC_KEY",
  "BLOCKCHAIN_RPC_URL",
  "RELAYER_PRIVATE_KEY",
  "TICKET_RIGHT_CONTRACT_ADDRESS",
  "TICKET_MARKETPLACE_CONTRACT_ADDRESS",
  "TICKET_REGISTRY_CONTRACT_ADDRESS",
  "PAYOS_CLIENT_ID",
  "PAYOS_API_KEY",
  "PAYOS_CHECKSUM_KEY",
  "SMTP_HOST",
  "SMTP_USER",
  "SMTP_PASS",
];

function normalizePem(value) {
  return value ? value.replace(/\\n/g, "\n") : value;
}

function validateRuntimeConfig(env = process.env) {
  const appMode = env.APP_MODE || (env.NODE_ENV === "production" ? "production" : "development");
  if (!APP_MODES.has(appMode)) throw new Error(`Invalid APP_MODE: ${appMode}`);
  const secureMode = appMode === "pilot" || appMode === "production";
  const missing = secureMode ? REQUIRED_SECURE_KEYS.filter((key) => !env[key]) : [];
  if (missing.length) throw new Error(`Missing required pilot configuration: ${missing.join(", ")}`);
  if (secureMode && (!env.CORS_ORIGINS || env.CORS_ORIGINS === "*")) {
    throw new Error("Missing required pilot configuration: CORS_ORIGINS");
  }
  return {
    appMode,
    secureMode,
    allowMocks: appMode === "development" && env.ALLOW_MOCKS !== "false",
    corsOrigins: (env.CORS_ORIGINS || "http://localhost:3000").split(",").map((v) => v.trim()).filter(Boolean),
    qrPrivateKey: normalizePem(env.QR_PRIVATE_KEY),
    qrPublicKey: normalizePem(env.QR_PUBLIC_KEY),
    qrKeyVersion: env.QR_KEY_VERSION || "v1",
    blockchainConfirmations: Number(env.BLOCKCHAIN_CONFIRMATIONS || (secureMode ? 2 : 1)),
  };
}

module.exports = { validateRuntimeConfig, normalizePem, REQUIRED_SECURE_KEYS };
