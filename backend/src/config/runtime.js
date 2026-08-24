const APP_MODES = new Set(["development", "pilot", "production", "test"]);

const REQUIRED_SECURE_KEYS = [
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET",
  "PII_ENCRYPTION_KEY",
  "CREDENTIAL_ENCRYPTION_KEY",
  "QR_PRIVATE_KEY",
  "QR_PUBLIC_KEY",
  "QR_KEY_VERSION",
  "DB_PASSWORD",
  "REDIS_PASSWORD",
  "CORS_ORIGINS",
  "BLOCKCHAIN_RPC_URL",
  "CHAIN_ID",
  "BLOCKCHAIN_CONFIRMATIONS",
  "RELAYER_PRIVATE_KEY",
  "TICKET_RIGHT_CONTRACT_ADDRESS",
  "TICKET_MARKETPLACE_CONTRACT_ADDRESS",
  "TICKET_REGISTRY_CONTRACT_ADDRESS",
  "PAYOS_CLIENT_ID",
  "PAYOS_API_KEY",
  "PAYOS_CHECKSUM_KEY",
  "PAYOS_RETURN_URL",
  "PAYOS_CANCEL_URL",
  "PUBLIC_APP_URL",
  "OBSERVABILITY_TOKEN",
  "SMTP_HOST",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM",
  "OUTBOX_POLL_INTERVAL_MS",
  "OUTBOX_PROCESSING_LEASE_MS",
  "WORKER_CONCURRENCY",
  "RECONCILIATION_INTERVAL_MS",
  "PLATFORM_FEE_PERCENT",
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
  if (secureMode && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error("JWT access and refresh secrets must be independent");
  }
  if (secureMode && env.PII_ENCRYPTION_KEY === env.CREDENTIAL_ENCRYPTION_KEY) {
    throw new Error("PII and credential encryption keys must be independent");
  }
  for (const key of ["CHAIN_ID", "BLOCKCHAIN_CONFIRMATIONS", "WORKER_CONCURRENCY", "OUTBOX_POLL_INTERVAL_MS", "OUTBOX_PROCESSING_LEASE_MS", "RECONCILIATION_INTERVAL_MS"]) {
    if (secureMode && (!Number.isInteger(Number(env[key])) || Number(env[key]) <= 0)) {
      throw new Error(`Invalid required pilot configuration: ${key}`);
    }
  }
  const platformFeePercent = Number(env.PLATFORM_FEE_PERCENT || 5);
  if (secureMode && (!Number.isFinite(platformFeePercent) || platformFeePercent < 0 || platformFeePercent > 100)) {
    throw new Error("Invalid required pilot configuration: PLATFORM_FEE_PERCENT must be between 0 and 100");
  }
  return {
    appMode,
    secureMode,
    allowMocks: appMode === "development" && env.ALLOW_MOCKS !== "false",
    corsOrigins: (env.CORS_ORIGINS || "http://localhost:3000").split(",").map((v) => v.trim()).filter(Boolean),
    qrPrivateKey: normalizePem(env.QR_PRIVATE_KEY),
    qrPublicKey: normalizePem(env.QR_PUBLIC_KEY),
    qrKeyVersion: env.QR_KEY_VERSION || "v1",
    publicAppUrl: env.PUBLIC_APP_URL || "http://localhost:3000",
    observabilityToken: env.OBSERVABILITY_TOKEN || null,
    trustProxy: Number(env.TRUST_PROXY || (secureMode ? 1 : 0)),
    blockchainConfirmations: Number(env.BLOCKCHAIN_CONFIRMATIONS || (secureMode ? 2 : 1)),
    reconciliationIntervalMs: Number(env.RECONCILIATION_INTERVAL_MS || 86400000),
    platformFeePercent,
  };
}

module.exports = { validateRuntimeConfig, normalizePem, REQUIRED_SECURE_KEYS };
