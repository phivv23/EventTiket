const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

function completeSecureEnv() {
  return {
    APP_MODE: "pilot",
    JWT_ACCESS_SECRET: "access-secret",
    JWT_REFRESH_SECRET: "refresh-secret",
    JWT_ISSUER: "vietticket-auth",
    JWT_AUDIENCE: "vietticket-api",
    PII_ENCRYPTION_KEY: "pii-key",
    CREDENTIAL_ENCRYPTION_KEY: "credential-key",
    QR_PRIVATE_KEY: "qr-private",
    QR_PUBLIC_KEY: "qr-public",
    BLOCKCHAIN_RPC_URL: "https://rpc.example",
    TICKET_RIGHT_CONTRACT_ADDRESS: "0x0000000000000000000000000000000000000001",
    TICKET_MARKETPLACE_CONTRACT_ADDRESS: "0x0000000000000000000000000000000000000002",
    TICKET_REGISTRY_CONTRACT_ADDRESS: "0x0000000000000000000000000000000000000003",
    PAYOS_CLIENT_ID: "client",
    PAYOS_API_KEY: "api-key",
    PAYOS_CHECKSUM_KEY: "checksum",
    PAYOS_RETURN_URL: "https://app.example/payment/success",
    PAYOS_CANCEL_URL: "https://app.example/payment/cancel",
    SMTP_HOST: "smtp.example",
    SMTP_USER: "smtp-user",
    SMTP_PASS: "smtp-pass",
    SMTP_FROM: "no-reply@app.example",
    CORS_ORIGINS: "https://app.example",
    PUBLIC_APP_URL: "https://app.example",
    OBSERVABILITY_TOKEN: "observability-secret",
    LOG_IP_HASH_SALT: "independent-log-ip-hash-salt",
    EXPECTED_SCHEMA_VERSION: "012_m6_production_observability.sql",
    READINESS_TIMEOUT_MS: "1500",
    LAUNCH_STAGE: "R0",
    PILOT_EVENT_IDS: "event-r0",
    PAYOS_ENVIRONMENT: "sandbox",
    ENABLE_RESALE: "false",
    ENABLE_OFFLINE_CHECKIN: "false",
    LAUNCH_MUTATIONS_ENABLED: "false",
    QR_KEY_VERSION: "v1",
    CHAIN_ID: "43113",
    BLOCKCHAIN_CONFIRMATIONS: "2",
    WORKER_CONCURRENCY: "2",
    OUTBOX_POLL_INTERVAL_MS: "5000",
    OUTBOX_PROCESSING_LEASE_MS: "120000",
    RECONCILIATION_INTERVAL_MS: "86400000",
    PLATFORM_FEE_PERCENT: "5",
    DB_PASSWORD: "database-secret",
    REDIS_PASSWORD: "redis-secret",
  };
}

async function withServer(app, callback) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const address = server.address();
    return await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("secure runtime requires observability token and public app URL", () => {
  const { validateRuntimeConfig } = require("../src/config/runtime");
  const env = completeSecureEnv();
  delete env.OBSERVABILITY_TOKEN;
  assert.throws(() => validateRuntimeConfig(env), /OBSERVABILITY_TOKEN/);
  env.OBSERVABILITY_TOKEN = "observability-secret";
  delete env.PUBLIC_APP_URL;
  assert.throws(() => validateRuntimeConfig(env), /PUBLIC_APP_URL/);
  const missingChain = completeSecureEnv();
  delete missingChain.CHAIN_ID;
  assert.throws(() => validateRuntimeConfig(missingChain), /CHAIN_ID/);
  const reusedJwtSecret = completeSecureEnv();
  reusedJwtSecret.JWT_REFRESH_SECRET = reusedJwtSecret.JWT_ACCESS_SECRET;
  assert.throws(() => validateRuntimeConfig(reusedJwtSecret), /independent/i);
  assert.equal(validateRuntimeConfig(completeSecureEnv()).secureMode, true);
});

test("secure payment router exposes PayOS only", async () => {
  const { createPaymentRouter } = require("../src/routes/payment.routes");
  const calls = [];
  const controller = {
    getOrderStatus: (_req, res) => res.json({ route: "status" }),
    createPayOSLink: (_req, res) => res.json({ route: "payos" }),
    handlePayOSWebhook: (_req, res) => res.json({ route: "payos-webhook" }),
    requestRefund: (_req, res) => res.sendStatus(201),
    completeRefund: (_req, res) => res.sendStatus(204),
    getVietQR: (_req, res) => { calls.push("vietqr"); res.json({ route: "vietqr" }); },
    getVNPayUrl: (_req, res) => { calls.push("vnpay"); res.json({ route: "vnpay" }); },
    handleWebhook: (_req, res) => { calls.push("generic"); res.json({ route: "generic" }); },
    handleVNPayIPN: (_req, res) => { calls.push("vnpay-ipn"); res.json({ route: "vnpay-ipn" }); },
  };
  const app = express();
  app.use(express.json());
  app.use(createPaymentRouter({ secureMode: true, paymentController: controller, authenticate: (_req, _res, next) => next() }));

  await withServer(app, async (baseUrl) => {
    assert.equal((await fetch(`${baseUrl}/order-1/payos`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/payos-webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 200);
    for (const [path, options] of [
      ["/order-1/vietqr"], ["/order-1/vnpay"], ["/webhook", { method: "POST" }], ["/vnpay-ipn"],
    ]) {
      const response = await fetch(`${baseUrl}${path}`, options);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, "PROVIDER_DISABLED");
    }
  });
  assert.deepEqual(calls, []);
});

test("development payment router keeps explicit legacy routes", async () => {
  const { createPaymentRouter } = require("../src/routes/payment.routes");
  const controller = {
    getOrderStatus: (_req, res) => res.sendStatus(204),
    createPayOSLink: (_req, res) => res.sendStatus(204),
    handlePayOSWebhook: (_req, res) => res.sendStatus(204),
    requestRefund: (_req, res) => res.sendStatus(201),
    completeRefund: (_req, res) => res.sendStatus(204),
    getVietQR: (_req, res) => res.json({ provider: "VIETQR" }),
    getVNPayUrl: (_req, res) => res.json({ provider: "VNPAY" }),
    handleWebhook: (_req, res) => res.sendStatus(204),
    handleVNPayIPN: (_req, res) => res.json({ provider: "VNPAY" }),
  };
  const app = express();
  app.use(createPaymentRouter({ secureMode: false, paymentController: controller, authenticate: (_req, _res, next) => next() }));
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/order-1/vnpay`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).provider, "VNPAY");
  });
});

test("observability guard rejects missing or wrong token in secure mode", () => {
  const { createObservabilityGuard } = require("../src/middlewares/observability.middleware");
  const guard = createObservabilityGuard({ secureMode: true, token: "secret-token" });
  const run = (authorization) => {
    let status;
    let nextCalled = false;
    guard({ get: () => authorization }, { status(code) { status = code; return this; }, json() {} }, () => { nextCalled = true; });
    return { status, nextCalled };
  };
  assert.deepEqual(run(undefined), { status: 401, nextCalled: false });
  assert.deepEqual(run("Bearer wrong"), { status: 401, nextCalled: false });
  assert.deepEqual(run("Bearer secret-token"), { status: undefined, nextCalled: true });
});

test("one-time auth tokens are random and only their hashes are persisted", () => {
  const { issueOneTimeToken, hashOneTimeToken } = require("../src/security/oneTimeToken");
  const first = issueOneTimeToken();
  const second = issueOneTimeToken();
  assert.notEqual(first.rawToken, second.rawToken);
  assert.equal(first.tokenHash, hashOneTimeToken(first.rawToken));
  assert.match(first.tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(Object.prototype.hasOwnProperty.call(first, "expiresAt"), false);
});

test("PayOS webhook normalization rejects fake references and non-paid states", () => {
  const { normalizePayOSWebhookData } = require("../src/services/payosWebhookValidation");
  const valid = { orderCode: 123, amount: 100000, currency: "VND", status: "PAID", reference: "txn-123" };
  assert.deepEqual(normalizePayOSWebhookData(valid), {
    providerOrderCode: "123",
    transactionId: "txn-123",
    amount: 100000,
    currency: "VND",
    status: "PAID",
  });
  assert.throws(() => normalizePayOSWebhookData({ ...valid, reference: undefined }), /reference/i);
  assert.throws(() => normalizePayOSWebhookData({ ...valid, currency: "USD" }), /currency/i);
  assert.throws(() => normalizePayOSWebhookData({ ...valid, status: "PENDING" }), /status/i);
});

test("invalid payment webhook input is classified as a client error", () => {
  const { normalizePayOSWebhookData } = require("../src/services/payosWebhookValidation");
  const { validatePaymentAgainstOrder } = require("../src/services/paymentValidation");
  assert.throws(
    () => normalizePayOSWebhookData({}),
    (error) => error.statusCode === 400 && /order code/i.test(error.message)
  );
  assert.throws(
    () => validatePaymentAgainstOrder(
      { order_code: "VTK-1", final_amount: 100000, status: "PENDING_PAYMENT" },
      { orderCode: "VTK-1", transactionId: "txn-1", amount: 1, currency: "VND", status: "PAID" }
    ),
    (error) => error.statusCode === 400 && /amount/i.test(error.message)
  );
});

test("PayOS webhook awaits the provider verifier before normalizing data", async () => {
  const { PayOSService } = require("../src/services/payos.service");
  const verified = {
    orderCode: 123456,
    reference: "payos-reference-1",
    amount: 100000,
    currency: "VND",
    status: "PAID",
  };
  let verifyCalls = 0;
  let paymentInput;
  const service = new PayOSService({
    pool: {
      async query(sql) {
        if (sql.includes("FROM orders")) return [[{ order_code: "VTK-1" }], []];
        return [[], []];
      },
    },
    paymentService: {
      async processPaymentWebhook(input) {
        paymentInput = input;
        return { status: "PAID" };
      },
    },
  });
  service.getPayOSClient = async () => ({
    isLive: true,
    client: {
      webhooks: {
        async verify() {
          verifyCalls += 1;
          return verified;
        },
      },
    },
  });

  const result = await service.processPayOSWebhook({ data: { signed: true } }, Buffer.from("signed-body"));

  assert.deepEqual(result, { status: "PAID" });
  assert.equal(verifyCalls, 1);
  assert.equal(paymentInput.transactionId, verified.reference);
  assert.equal(paymentInput.providerOrderCode, String(verified.orderCode));
});

test("purchase payment policy allows PayOS only in secure mode", () => {
  const { assertPurchasePaymentMethod } = require("../src/services/paymentProviderPolicy");
  assert.doesNotThrow(() => assertPurchasePaymentMethod({ secureMode: true, allowMocks: false }, "PAYOS"));
  assert.throws(() => assertPurchasePaymentMethod({ secureMode: true, allowMocks: false }, "VIETQR"), /PAYOS/i);
  assert.throws(() => assertPurchasePaymentMethod({ secureMode: true, allowMocks: false }, "VNPAY"), /PAYOS/i);
  assert.throws(() => assertPurchasePaymentMethod({ secureMode: true, allowMocks: false }, "MOCK_BANK"), /PAYOS/i);
  assert.doesNotThrow(() => assertPurchasePaymentMethod({ secureMode: false, allowMocks: true }, "MOCK_BANK"));
});

test("Redis rate limit store returns shared hit count and reset time", async () => {
  const calls = [];
  const redis = {
    async eval(script, numberOfKeys, key, windowMs) {
      calls.push({ script, numberOfKeys, key, windowMs });
      return [3, 15000];
    },
  };
  const { RedisRateLimitStore } = require("../src/middlewares/redisRateLimitStore");
  const store = new RedisRateLimitStore({ redis, prefix: "test:" });
  store.init({ windowMs: 60000 });
  const result = await store.increment("127.0.0.1");
  assert.equal(result.totalHits, 3);
  assert.ok(result.resetTime instanceof Date);
  assert.equal(calls[0].key, "test:127.0.0.1");
  assert.equal(calls[0].windowMs, 60000);
});

test("auth rate-limit keys combine IP and a non-PII account hash", () => {
  const { buildAccountRateLimitKey } = require("../src/middlewares/accountRateLimitKey");
  const first = buildAccountRateLimitKey({ ip: "127.0.0.1", body: { email: "User@Example.com" }, path: "/login" });
  const same = buildAccountRateLimitKey({ ip: "127.0.0.1", body: { email: "user@example.com" }, path: "/login" });
  const other = buildAccountRateLimitKey({ ip: "127.0.0.1", body: { email: "other@example.com" }, path: "/login" });
  assert.equal(first, same);
  assert.notEqual(first, other);
  assert.doesNotMatch(first, /example\.com/i);
});

test("auth recovery and role validators enforce secure inputs", () => {
  const {
    emailTokenSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
    updateRoleSchema,
  } = require("../src/validators/schemas");
  assert.equal(emailTokenSchema.parse({ token: "a".repeat(32) }).token.length, 32);
  assert.equal(forgotPasswordSchema.parse({ email: "user@example.com" }).email, "user@example.com");
  assert.throws(() => resetPasswordSchema.parse({ token: "short", password: "weak" }));
  assert.equal(updateRoleSchema.parse({ role: "STAFF" }).role, "STAFF");
  assert.throws(() => updateRoleSchema.parse({ role: "SUPERADMIN" }));
});

test("migration planner discovers ordered SQL files and stable checksums", () => {
  const path = require("node:path");
  const { discoverMigrationFiles, migrationChecksum } = require("../../database/scripts/migrationPlan");
  const directory = path.join(__dirname, "..", "..", "database", "migrations");
  const files = discoverMigrationFiles(directory);
  assert.ok(files.length >= 7);
  assert.deepEqual(files, [...files].sort());
  assert.equal(migrationChecksum("SELECT 1"), migrationChecksum("SELECT 1"));
  assert.notEqual(migrationChecksum("SELECT 1"), migrationChecksum("SELECT 2"));
});

test("backend container healthcheck targets the IPv4 listener", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const dockerfile = fs.readFileSync(path.join(__dirname, "..", "Dockerfile"), "utf8");
  assert.match(dockerfile, /http:\/\/127\.0\.0\.1:5000\/live/);
  assert.doesNotMatch(dockerfile, /http:\/\/localhost:5000\/health/);
});

test("frontend container healthcheck targets the IPv4 listener", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const dockerfile = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "Dockerfile"), "utf8");
  assert.match(dockerfile, /http:\/\/127\.0\.0\.1:8080\//);
  assert.doesNotMatch(dockerfile, /http:\/\/localhost\//);
});

test("production frontend defaults API calls to the same-origin reverse proxy", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const source = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "services", "api.js"), "utf8");
  assert.match(source, /import\.meta\.env\.PROD/);
  assert.match(source, /return ["']\/api["']/);
});

test("Docker build context excludes nested environment files", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const dockerignore = fs.readFileSync(path.join(__dirname, "..", "..", ".dockerignore"), "utf8");
  assert.match(dockerignore, /^\*\*\/\.env$/m);
  assert.match(dockerignore, /^\*\*\/\.env\.\*$/m);
});

test("CI Docker smoke generates syntactically valid non-secret blockchain values", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const workflow = fs.readFileSync(path.join(__dirname, "..", "..", ".github", "workflows", "pilot-ci.yml"), "utf8");
  assert.match(workflow, /test_relayer_key=/);
  assert.match(workflow, /RELAYER_PRIVATE_KEY=\$\{test_relayer_key\}/);
  assert.match(workflow, /TICKET_RIGHT_CONTRACT_ADDRESS=0x[0-9a-f]{40}/);
});

test("frontend logout revokes the persisted refresh session before clearing local state", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const source = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "hooks", "useAuth.jsx"), "utf8");
  assert.match(source, /api\.post\(["']\/auth\/logout["']/);
  assert.match(source, /refreshToken/);
});
