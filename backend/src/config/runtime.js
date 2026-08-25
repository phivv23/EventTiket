const APP_MODES = new Set(["development", "pilot", "production", "test"]);

const REQUIRED_SECURE_KEYS = [
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET",
  "JWT_ISSUER",
  "JWT_AUDIENCE",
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
  "LOG_IP_HASH_SALT",
  "EXPECTED_SCHEMA_VERSION",
  "READINESS_TIMEOUT_MS",
  "SMTP_HOST",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM",
  "OUTBOX_POLL_INTERVAL_MS",
  "OUTBOX_PROCESSING_LEASE_MS",
  "WORKER_CONCURRENCY",
  "RECONCILIATION_INTERVAL_MS",
  "PLATFORM_FEE_PERCENT",
  "LAUNCH_STAGE",
  "PILOT_EVENT_IDS",
  "PAYOS_ENVIRONMENT",
  "ENABLE_RESALE",
  "ENABLE_OFFLINE_CHECKIN",
  "LAUNCH_MUTATIONS_ENABLED",
];

const REQUIRED_WORKER_KEYS = [
  "RELAYER_SIGNER_MODE",
  "RELAYER_MIN_BALANCE_WEI",
  "BLOCKCHAIN_TX_TIMEOUT_MS",
  "BLOCKCHAIN_REPLACEMENT_AFTER_MS",
  "BLOCKCHAIN_MAX_FEE_GWEI",
  "BLOCKCHAIN_MAX_PRIORITY_FEE_GWEI",
  "DEPLOYMENT_MANIFEST_PATH",
  "EXPECTED_RELEASE_ID",
];

function normalizePem(value) {
  return value ? value.replace(/\\n/g, "\n") : value;
}

function validateRuntimeConfig(env = process.env) {
  const appMode = env.APP_MODE || (env.NODE_ENV === "production" ? "production" : "development");
  if (!APP_MODES.has(appMode)) throw new Error(`Invalid APP_MODE: ${appMode}`);
  const secureMode = appMode === "pilot" || appMode === "production";
  const processRole = env.PROCESS_ROLE || (secureMode ? "api" : "combined");
  const missing = secureMode ? REQUIRED_SECURE_KEYS.filter((key) => !env[key]) : [];
  if (missing.length) throw new Error(`Missing required pilot configuration: ${missing.join(", ")}`);
  if (secureMode && processRole !== "worker" && env.RELAYER_PRIVATE_KEY) {
    throw new Error("Relayer signing material may only be injected into the blockchain worker");
  }
  if (secureMode && processRole === "worker") {
    const missingWorker = REQUIRED_WORKER_KEYS.filter((key) => !env[key]);
    if (missingWorker.length) throw new Error(`Missing required blockchain worker configuration: ${missingWorker.join(", ")}`);
  }
  if (secureMode && (!env.CORS_ORIGINS || env.CORS_ORIGINS === "*")) {
    throw new Error("Missing required pilot configuration: CORS_ORIGINS");
  }
  if (secureMode && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error("JWT access and refresh secrets must be independent");
  }
  if (secureMode && env.PII_ENCRYPTION_KEY === env.CREDENTIAL_ENCRYPTION_KEY) {
    throw new Error("PII and credential encryption keys must be independent");
  }
  for (const key of ["CHAIN_ID", "BLOCKCHAIN_CONFIRMATIONS", "WORKER_CONCURRENCY", "OUTBOX_POLL_INTERVAL_MS", "OUTBOX_PROCESSING_LEASE_MS", "RECONCILIATION_INTERVAL_MS", "READINESS_TIMEOUT_MS"]) {
    if (secureMode && (!Number.isInteger(Number(env[key])) || Number(env[key]) <= 0)) {
      throw new Error(`Invalid required pilot configuration: ${key}`);
    }
  }
  const platformFeePercent = Number(env.PLATFORM_FEE_PERCENT || 5);
  if (secureMode && (!Number.isFinite(platformFeePercent) || platformFeePercent < 0 || platformFeePercent > 100)) {
    throw new Error("Invalid required pilot configuration: PLATFORM_FEE_PERCENT must be between 0 and 100");
  }
  const launchStage = env.LAUNCH_STAGE || "R0";
  const payosEnvironment = env.PAYOS_ENVIRONMENT || (secureMode ? null : "sandbox");
  const booleanValue = (key, fallback = false) => {
    const value = env[key];
    if (value === undefined || value === "") return fallback;
    if (!new Set(["true", "false"]).has(String(value).toLowerCase())) {
      throw new Error(`Invalid required pilot configuration: ${key} must be true or false`);
    }
    return String(value).toLowerCase() === "true";
  };
  const enableResale = booleanValue("ENABLE_RESALE", false);
  const enableOfflineCheckin = booleanValue("ENABLE_OFFLINE_CHECKIN", false);
  const launchMutationsEnabled = booleanValue("LAUNCH_MUTATIONS_ENABLED", !secureMode);
  const pilotEventIds = [...new Set(String(env.PILOT_EVENT_IDS || "").split(",").map((value) => value.trim()).filter(Boolean))];
  if (secureMode && !new Set(["R0", "R1", "R2"]).has(launchStage)) {
    throw new Error("Invalid required pilot configuration: LAUNCH_STAGE must be R0, R1 or R2");
  }
  if (secureMode && pilotEventIds.length === 0) {
    throw new Error("Invalid required pilot configuration: PILOT_EVENT_IDS must contain at least one event");
  }
  if (secureMode && !new Set(["sandbox", "live"]).has(payosEnvironment)) {
    throw new Error("Invalid required pilot configuration: PAYOS_ENVIRONMENT must be sandbox or live");
  }
  if (secureMode && launchStage === "R0" && payosEnvironment !== "sandbox") {
    throw new Error("R0 requires the PayOS sandbox environment");
  }
  if (secureMode && launchStage !== "R2" && enableResale) {
    throw new Error(`Resale cannot be enabled during ${launchStage}`);
  }
  if (secureMode && launchStage !== "R2" && enableOfflineCheckin) {
    throw new Error(`Offline check-in cannot be enabled during ${launchStage}`);
  }
  const signerMode = env.RELAYER_SIGNER_MODE || (secureMode ? null : "local");
  if (secureMode && processRole === "worker" && !new Set(["local", "rpc"]).has(signerMode)) {
    throw new Error("RELAYER_SIGNER_MODE must be local or rpc");
  }
  if (processRole === "worker" && appMode === "production" && signerMode !== "rpc") {
    throw new Error("Production blockchain worker requires a managed RPC signer");
  }
  if (processRole === "worker" && signerMode === "local" && !env.RELAYER_PRIVATE_KEY) {
    throw new Error("RELAYER_PRIVATE_KEY is required for local signer mode");
  }
  if (processRole === "worker" && signerMode === "rpc" && (!env.RELAYER_SIGNER_RPC_URL || !env.RELAYER_SIGNER_ADDRESS)) {
    throw new Error("Managed RPC signer URL and address are required");
  }
  for (const key of ["RELAYER_MIN_BALANCE_WEI", "BLOCKCHAIN_TX_TIMEOUT_MS", "BLOCKCHAIN_REPLACEMENT_AFTER_MS", "BLOCKCHAIN_MAX_FEE_GWEI", "BLOCKCHAIN_MAX_PRIORITY_FEE_GWEI"]) {
    if (secureMode && processRole === "worker" && (!Number.isFinite(Number(env[key])) || Number(env[key]) <= 0)) {
      throw new Error(`Invalid required blockchain worker configuration: ${key}`);
    }
  }
  if (secureMode && processRole === "worker" && !/^[0-9a-f]{64}$/i.test(env.EXPECTED_RELEASE_ID || "")) {
    throw new Error("EXPECTED_RELEASE_ID must be a 64-character hex digest");
  }
  return {
    appMode,
    secureMode,
    processRole,
    signerMode,
    allowMocks: appMode === "development" && env.ALLOW_MOCKS !== "false",
    jwtIssuer: env.JWT_ISSUER || "vietticket-auth",
    jwtAudience: env.JWT_AUDIENCE || "vietticket-api",
    corsOrigins: (env.CORS_ORIGINS || "http://localhost:3000").split(",").map((v) => v.trim()).filter(Boolean),
    qrPrivateKey: normalizePem(env.QR_PRIVATE_KEY),
    qrPublicKey: normalizePem(env.QR_PUBLIC_KEY),
    qrKeyVersion: env.QR_KEY_VERSION || "v1",
    publicAppUrl: env.PUBLIC_APP_URL || "http://localhost:3000",
    observabilityToken: env.OBSERVABILITY_TOKEN || null,
    expectedSchemaVersion: env.EXPECTED_SCHEMA_VERSION || "012_m6_production_observability.sql",
    readinessTimeoutMs: Number(env.READINESS_TIMEOUT_MS || 1500),
    trustProxy: Number(env.TRUST_PROXY || (secureMode ? 1 : 0)),
    blockchainConfirmations: Number(env.BLOCKCHAIN_CONFIRMATIONS || (secureMode ? 2 : 1)),
    reconciliationIntervalMs: Number(env.RECONCILIATION_INTERVAL_MS || 86400000),
    platformFeePercent,
    launchStage,
    pilotEventIds,
    payosEnvironment,
    enableResale,
    enableOfflineCheckin,
    launchMutationsEnabled,
    relayerMinBalanceWei: BigInt(env.RELAYER_MIN_BALANCE_WEI || 0),
    blockchainTxTimeoutMs: Number(env.BLOCKCHAIN_TX_TIMEOUT_MS || 120000),
    blockchainReplacementAfterMs: Number(env.BLOCKCHAIN_REPLACEMENT_AFTER_MS || 60000),
    blockchainMaxFeeGwei: Number(env.BLOCKCHAIN_MAX_FEE_GWEI || 100),
    blockchainMaxPriorityFeeGwei: Number(env.BLOCKCHAIN_MAX_PRIORITY_FEE_GWEI || 5),
    deploymentManifestPath: env.DEPLOYMENT_MANIFEST_PATH || null,
    expectedReleaseId: env.EXPECTED_RELEASE_ID || null,
  };
}

module.exports = { validateRuntimeConfig, normalizePem, REQUIRED_SECURE_KEYS, REQUIRED_WORKER_KEYS };
