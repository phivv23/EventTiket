const test = require("node:test");
const assert = require("node:assert/strict");

function secureEnv(overrides = {}) {
  const { REQUIRED_SECURE_KEYS } = require("../src/config/runtime");
  const env = Object.fromEntries(REQUIRED_SECURE_KEYS.map((key) => [key, "value"]));
  return {
    ...env,
    APP_MODE: "pilot",
    CHAIN_ID: "43113",
    BLOCKCHAIN_CONFIRMATIONS: "2",
    WORKER_CONCURRENCY: "2",
    OUTBOX_POLL_INTERVAL_MS: "5000",
    OUTBOX_PROCESSING_LEASE_MS: "120000",
    RECONCILIATION_INTERVAL_MS: "86400000",
    READINESS_TIMEOUT_MS: "1500",
    PLATFORM_FEE_PERCENT: "5",
    LAUNCH_STAGE: "R0",
    PILOT_EVENT_IDS: "event-r0",
    PAYOS_ENVIRONMENT: "sandbox",
    ENABLE_RESALE: "false",
    ENABLE_OFFLINE_CHECKIN: "false",
    LAUNCH_MUTATIONS_ENABLED: "false",
    JWT_ACCESS_SECRET: "access",
    JWT_REFRESH_SECRET: "refresh",
    PII_ENCRYPTION_KEY: "pii",
    CREDENTIAL_ENCRYPTION_KEY: "credential",
    CORS_ORIGINS: "https://app.example",
    ...overrides,
  };
}

test("secure API process does not receive or require relayer signing material", () => {
  const { validateRuntimeConfig } = require("../src/config/runtime");
  const env = secureEnv({ PROCESS_ROLE: "api" });
  delete env.RELAYER_PRIVATE_KEY;
  delete env.RELAYER_SIGNER_RPC_URL;
  delete env.RELAYER_SIGNER_ADDRESS;
  assert.equal(validateRuntimeConfig(env).secureMode, true);
});

test("pilot worker permits an isolated local testnet key", () => {
  const { validateRuntimeConfig } = require("../src/config/runtime");
  const config = validateRuntimeConfig(secureEnv({
    PROCESS_ROLE: "worker",
    RELAYER_SIGNER_MODE: "local",
    RELAYER_PRIVATE_KEY: `0x${"1".repeat(64)}`,
    RELAYER_MIN_BALANCE_WEI: "1",
    BLOCKCHAIN_TX_TIMEOUT_MS: "120000",
    BLOCKCHAIN_REPLACEMENT_AFTER_MS: "60000",
    BLOCKCHAIN_MAX_FEE_GWEI: "100",
    BLOCKCHAIN_MAX_PRIORITY_FEE_GWEI: "5",
    DEPLOYMENT_MANIFEST_PATH: "/run/secrets/fuji-release.json",
    EXPECTED_RELEASE_ID: "a".repeat(64),
  }));
  assert.equal(config.signerMode, "local");
});

test("production worker rejects plaintext local key and accepts managed RPC signer config", () => {
  const { validateRuntimeConfig } = require("../src/config/runtime");
  const common = {
    APP_MODE: "production",
    PROCESS_ROLE: "worker",
    RELAYER_MIN_BALANCE_WEI: "1",
    BLOCKCHAIN_TX_TIMEOUT_MS: "120000",
    BLOCKCHAIN_REPLACEMENT_AFTER_MS: "60000",
    BLOCKCHAIN_MAX_FEE_GWEI: "100",
    BLOCKCHAIN_MAX_PRIORITY_FEE_GWEI: "5",
    DEPLOYMENT_MANIFEST_PATH: "/run/secrets/mainnet-release.json",
    EXPECTED_RELEASE_ID: "b".repeat(64),
  };
  assert.throws(() => validateRuntimeConfig(secureEnv({
    ...common, RELAYER_SIGNER_MODE: "local", RELAYER_PRIVATE_KEY: `0x${"2".repeat(64)}`,
  })), /managed|rpc/i);
  const config = validateRuntimeConfig(secureEnv({
    ...common,
    RELAYER_SIGNER_MODE: "rpc",
    RELAYER_SIGNER_RPC_URL: "https://managed-signer.internal",
    RELAYER_SIGNER_ADDRESS: "0x0000000000000000000000000000000000000011",
  }));
  assert.equal(config.signerMode, "rpc");
});
