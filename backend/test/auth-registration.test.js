const test = require("node:test");
const assert = require("node:assert/strict");

test("registration creates an unverified customer and does not issue a session", async () => {
  const { AuthService } = require("../src/services/auth.service");
  const calls = [];
  const connection = {
    async beginTransaction() {},
    async query(sql, params = []) { calls.push({ sql, params }); return [[], []]; },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const verification = [];
  const service = new AuthService({
    pool: {
      async query(sql, params = []) {
        calls.push({ sql, params });
        if (sql.includes("SELECT id FROM users")) return [[], []];
        return [[], []];
      },
      async getConnection() { return connection; },
    },
    bcrypt: { async hash() { return "password-hash"; } },
    ethers: { Wallet: { createRandom() { return { address: "0x0000000000000000000000000000000000000001", privateKey: "private-key" }; } } },
    encryptSecret: () => "encrypted-private-key",
    accountSecurityService: {
      async createEmailVerificationToken(input) { verification.push(input); },
    },
    jwt: { sign() { throw new Error("registration must not create JWTs"); } },
  });

  const result = await service.register({
    email: "user@example.com",
    password: "strong-password",
    fullName: "Test User",
    phone: "0900000000",
    role: "ADMIN",
  });

  const userInsert = calls.find((call) => call.sql.includes("INSERT INTO users"));
  assert.ok(userInsert.sql.includes("'PENDING_VERIFICATION'"));
  assert.ok(userInsert.sql.includes(", 0)"));
  assert.equal(result.verificationRequired, true);
  assert.equal(result.user.role, "CUSTOMER");
  assert.equal(Object.prototype.hasOwnProperty.call(result, "token"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(result, "refreshToken"), false);
  assert.equal(verification.length, 1);
  assert.equal(verification[0].email, "user@example.com");
});

test("login verifies the password before revealing that email verification is pending", async () => {
  const { AuthService } = require("../src/services/auth.service");
  let passwordMatches = false;
  let compareCalls = 0;
  const service = new AuthService({
    pool: {
      async query() {
        return [[{
          id: "user-1",
          email: "user@example.com",
          password_hash: "stored-hash",
          full_name: "Test User",
          role: "CUSTOMER",
          status: "PENDING_VERIFICATION",
          wallet_address: "0x0000000000000000000000000000000000000001",
        }], []];
      },
    },
    bcrypt: {
      async compare() {
        compareCalls += 1;
        return passwordMatches;
      },
    },
  });

  await assert.rejects(
    service.login({ email: "user@example.com", password: "wrong" }),
    (error) => error.statusCode === 401 && /invalid email or password/i.test(error.message)
  );
  passwordMatches = true;
  await assert.rejects(
    service.login({ email: "user@example.com", password: "correct" }),
    (error) => error.statusCode === 403 && error.code === "EMAIL_VERIFICATION_REQUIRED"
  );
  assert.equal(compareCalls, 2);
});

test("logout revokes the refresh session even without an access-token user id", async () => {
  const { AuthService } = require("../src/services/auth.service");
  const calls = [];
  const service = new AuthService({
    pool: { async query(sql, params) { calls.push({ sql, params }); return [{ affectedRows: 1 }, []]; } },
    jwt: { verify() { return { userId: "user-1", sessionId: "session-1", type: "refresh" }; } },
    jwtRefreshSecret: "refresh-secret",
  });

  const result = await service.logout("signed-refresh-token");

  assert.equal(result, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /id = \?/);
  assert.deepEqual(calls[0].params.slice(0, 2), ["session-1", "user-1"]);
});
