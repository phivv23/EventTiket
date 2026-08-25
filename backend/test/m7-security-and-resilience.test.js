const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const src = (relative) => fs.readFileSync(path.join(__dirname, "..", "src", relative), "utf8");

after(async () => {
  const redis = require("../src/config/redis");
  if (redis.status !== "end") await redis.quit().catch(() => redis.disconnect());
});

test("M7 PayOS client factory never returns decrypted credential material", async () => {
  const previous = {
    clientId: process.env.PAYOS_CLIENT_ID,
    apiKey: process.env.PAYOS_API_KEY,
    checksum: process.env.PAYOS_CHECKSUM_KEY,
  };
  process.env.PAYOS_CLIENT_ID = "m7-client";
  process.env.PAYOS_API_KEY = "m7-api-secret";
  process.env.PAYOS_CHECKSUM_KEY = "m7-checksum-secret";
  try {
    const { PayOSService } = require("../src/services/payos.service");
    const service = new PayOSService({
      pool: { async query() { return [[], []]; } },
      PayOS: class FakePayOS {},
    });
    const result = await service.getPayOSClient();
    assert.deepEqual(Object.keys(result).sort(), ["client", "isLive"]);
    assert.equal(JSON.stringify(result).includes("m7-api-secret"), false);
    assert.equal(JSON.stringify(result).includes("m7-checksum-secret"), false);
  } finally {
    if (previous.clientId === undefined) delete process.env.PAYOS_CLIENT_ID; else process.env.PAYOS_CLIENT_ID = previous.clientId;
    if (previous.apiKey === undefined) delete process.env.PAYOS_API_KEY; else process.env.PAYOS_API_KEY = previous.apiKey;
    if (previous.checksum === undefined) delete process.env.PAYOS_CHECKSUM_KEY; else process.env.PAYOS_CHECKSUM_KEY = previous.checksum;
  }
});

test("M7 attendee CSV masks identity and neutralizes spreadsheet formulas", () => {
  const { csvCell, identityForExport } = require("../src/services/organizer.service");
  assert.equal(identityForExport("001201009988"), "0012****9988");
  assert.equal(csvCell("=HYPERLINK(\"https://evil.example\")"), "\"'=HYPERLINK(\"\"https://evil.example\"\")\"");
  assert.equal(csvCell("normal, value"), "\"normal, value\"");
  assert.equal(csvCell("+1+1").startsWith("\"'+"), true);
});

test("M7 organizer settings response and logs never disclose PayOS secrets or bank account numbers", () => {
  const { publicBankSettings } = require("../src/services/organizer.service");
  const result = publicBankSettings({
    bankId: "MB", accountNumber: "0934567890", accountHolderName: "TEST",
    payosClientId: "client-secret", payosApiKey: "api-secret", payosChecksumKey: "checksum-secret",
  });
  assert.deepEqual(result, {
    success: true, bankId: "MB", accountNumber: "0934567890", accountHolderName: "TEST", payosConfigured: true,
  });
  const organizer = src("services/organizer.service.js");
  assert.doesNotMatch(organizer, /logger\.(?:info|warn|error)\([^\n]*accountNumber/);
  assert.doesNotMatch(organizer, /accountNumber:\s*"0934567890"/);
  const page = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "pages", "OrganizerDashboardPage.jsx"), "utf8");
  assert.doesNotMatch(page, /accountNumber:\s*"0934567890"/);
});

test("M7 blank organizer credential fields preserve the existing encrypted PayOS configuration", () => {
  const organizer = src("services/organizer.service.js");
  assert.match(organizer, /payos_client_id\s*=\s*COALESCE\(VALUES\(payos_client_id\),\s*payos_client_id\)/i);
  assert.match(organizer, /payos_api_key\s*=\s*COALESCE\(VALUES\(payos_api_key\),\s*payos_api_key\)/i);
  assert.match(organizer, /payos_checksum_key\s*=\s*COALESCE\(VALUES\(payos_checksum_key\),\s*payos_checksum_key\)/i);
});

test("M7 PayOS credential rotation accepts all three values or none", () => {
  const { updateBankSettingsSchema } = require("../src/validators/schemas");
  const bank = { bankId: "MB", accountNumber: "0123456789", accountHolderName: "VIETTICKET" };
  assert.equal(updateBankSettingsSchema.safeParse(bank).success, true);
  assert.equal(updateBankSettingsSchema.safeParse({ ...bank, payosClientId: "only-one" }).success, false);
  assert.equal(updateBankSettingsSchema.safeParse({
    ...bank, payosClientId: "client", payosApiKey: "api", payosChecksumKey: "checksum",
  }).success, true);
});

test("M7 waiting-room pass is server-verified and organizer discharge is event-scoped", async () => {
  const { WaitingRoomService } = require("../src/services/waitingRoom.service");
  const calls = [];
  const service = new WaitingRoomService({
    redis: {
      async get(key) { calls.push(["get", key]); return "pass-valid-token"; },
      async zrange() { calls.push(["zrange"]); return []; },
      async zcard() { return 0; },
    },
    pool: {
      async query(sql, params) {
        calls.push(["query", sql, params]);
        return [[{ organizer_id: "owner-1" }], []];
      },
    },
    logger: { info() {} },
  });
  await service.assertAccessPass("event-1", "buyer-1", "pass-valid-token");
  await assert.rejects(() => service.assertAccessPass("event-1", "buyer-1", "pass-forged"), /waiting room/i);
  await assert.rejects(
    () => service.dischargeBatch("event-1", 10, { userId: "other-organizer", role: "ORGANIZER" }),
    /unauthorized|forbidden/i
  );
  assert.equal(calls.some(([name]) => name === "zrange"), false);
  await service.dischargeBatch("event-1", 10, { userId: "admin-1", role: "ADMIN" });
  assert.equal(calls.some(([name]) => name === "zrange"), true);
  assert.doesNotMatch(src("services/waitingRoom.service.js"), /with pass \$\{accessPass\}/);
  assert.doesNotMatch(src("services/waitingRoom.service.js"), /uuidv4\(\)\.slice/);
});

test("M7 checkout contract forwards the admission pass to server enforcement", () => {
  const controller = src("controllers/ticket.controller.js");
  const service = src("services/ticket.service.js");
  const schema = src("validators/schemas.js");
  const page = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "pages", "EventDetailPage.jsx"), "utf8");
  assert.match(controller, /accessPass/);
  assert.match(schema, /accessPass:\s*z\.string/);
  assert.match(service, /assertAccessPass/);
  assert.match(service, /sales_status\s*===\s*"GENERAL_SALE"/);
  assert.match(page, /accessPass/);
});

test("M7 JWTs minimize claims and pin algorithm, issuer and audience", async () => {
  const { AuthService } = require("../src/services/auth.service");
  const signed = [];
  const service = new AuthService({
    pool: { async query() { return [[], []]; } },
    jwt: { sign(payload, secret, options) { signed.push({ payload, secret, options }); return `token-${signed.length}`; } },
    jwtAccessSecret: "access-secret",
    jwtRefreshSecret: "refresh-secret",
    jwtIssuer: "issuer.example",
    jwtAudience: "audience.example",
  });
  await service.generateTokens({ userId: "user-1", email: "pii@example.com", role: "ADMIN", walletAddress: "0xabc" });
  assert.deepEqual(signed[0].payload, { userId: "user-1", type: "access" });
  assert.equal(signed[0].options.algorithm, "HS256");
  assert.equal(signed[0].options.issuer, "issuer.example");
  assert.equal(signed[0].options.audience, "audience.example");
  assert.equal(signed[1].options.algorithm, "HS256");
  assert.equal(signed[1].options.issuer, "issuer.example");
  assert.equal(signed[1].options.audience, "audience.example");
  assert.match(src("middlewares/auth.middleware.js"), /algorithms:\s*\["HS256"\]/);
});

test("M7 readiness dependency failure is bounded by a deadline", async () => {
  const { RuntimeLifecycle, createReadinessCheck } = require("../src/observability/readiness");
  const lifecycle = new RuntimeLifecycle();
  lifecycle.markReady();
  const never = new Promise(() => {});
  const check = createReadinessCheck({
    pool: { query() { return never; } },
    redis: { ping() { return never; } },
    lifecycle,
    expectedSchemaVersion: "012_m6_production_observability.sql",
    timeoutMs: 20,
  });
  const started = Date.now();
  assert.deepEqual(await check(), { ready: false, reason: "dependency_timeout" });
  assert.ok(Date.now() - started < 250);
});
