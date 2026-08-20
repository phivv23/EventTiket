const test = require("node:test");
const assert = require("node:assert/strict");

function createConnection(handler) {
  return {
    calls: [],
    committed: false,
    rolledBack: false,
    released: false,
    async beginTransaction() {},
    async query(sql, params = []) {
      this.calls.push({ sql, params });
      return handler ? handler(sql, params) : [[], []];
    },
    async commit() { this.committed = true; },
    async rollback() { this.rolledBack = true; },
    release() { this.released = true; },
  };
}

test("email verification stores only a token hash and emails the raw token", async () => {
  const { AccountSecurityService } = require("../src/services/accountSecurity.service");
  const connection = createConnection();
  const sent = [];
  const service = new AccountSecurityService({
    pool: { query: connection.query.bind(connection) },
    emailService: { async sendEmailVerification(email, url) { sent.push({ email, url }); } },
    publicAppUrl: "https://app.example",
  });

  await service.createEmailVerificationToken({ userId: "user-1", email: "user@example.com" }, connection);
  const insert = connection.calls.find((call) => call.sql.includes("INSERT INTO email_verification_tokens"));
  assert.ok(insert);
  assert.match(insert.params[2], /^[a-f0-9]{64}$/);
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /^https:\/\/app\.example\/verify-email\?token=/);
  const rawToken = new URL(sent[0].url).searchParams.get("token");
  assert.ok(rawToken);
  assert.ok(!JSON.stringify(connection.calls).includes(rawToken));
});

test("password reset consumes the token and revokes every refresh session", async () => {
  const { AccountSecurityService } = require("../src/services/accountSecurity.service");
  const connection = createConnection((sql) => {
    if (sql.includes("FROM password_reset_tokens") && sql.includes("FOR UPDATE")) {
      return [[{ id: "reset-1", user_id: "user-1" }], []];
    }
    return [[], []];
  });
  const service = new AccountSecurityService({
    pool: { async getConnection() { return connection; } },
    bcrypt: { async hash() { return "new-password-hash"; } },
    emailService: {},
    publicAppUrl: "https://app.example",
  });

  await service.resetPassword("raw-reset-token-value-that-is-long-enough", "a-strong-password");
  assert.equal(connection.committed, true);
  assert.equal(connection.rolledBack, false);
  assert.ok(connection.calls.some((call) => call.sql.includes("UPDATE users SET password_hash")));
  assert.ok(connection.calls.some((call) => call.sql.includes("UPDATE password_reset_tokens SET used_at")));
  assert.ok(connection.calls.some((call) => call.sql.includes("UPDATE refresh_sessions SET revoked_at")));
  assert.ok(connection.calls.some((call) => call.sql.includes("INSERT INTO audit_logs")));
});

test("email verification cannot reactivate a suspended account", async () => {
  const { AccountSecurityService } = require("../src/services/accountSecurity.service");
  const connection = createConnection((sql) => {
    if (sql.includes("FROM email_verification_tokens")) return [[], []];
    return [[], []];
  });
  const service = new AccountSecurityService({
    pool: { async getConnection() { return connection; } },
    emailService: {},
    publicAppUrl: "https://app.example",
  });

  await assert.rejects(service.verifyEmail("raw-verification-token-that-is-long-enough"), /invalid or expired/i);
  const tokenLookup = connection.calls.find((call) => call.sql.includes("FROM email_verification_tokens"));
  assert.match(tokenLookup.sql, /u\.status = 'PENDING_VERIFICATION'/);
});

test("admin role assignment records immutable before and after state", async () => {
  const { AccountSecurityService } = require("../src/services/accountSecurity.service");
  const connection = createConnection((sql) => {
    if (sql.includes("SELECT id, role") && sql.includes("FOR UPDATE")) {
      return [[{ id: "target-1", role: "CUSTOMER" }], []];
    }
    return [[], []];
  });
  const service = new AccountSecurityService({
    pool: { async getConnection() { return connection; } },
    emailService: {},
    publicAppUrl: "https://app.example",
  });

  const result = await service.updateUserRole({
    actorUserId: "admin-1",
    targetUserId: "target-1",
    role: "STAFF",
    requestId: "request-1",
    ipAddress: "127.0.0.1",
  });
  assert.deepEqual(result, { userId: "target-1", previousRole: "CUSTOMER", role: "STAFF" });
  const audit = connection.calls.find((call) => call.sql.includes("INSERT INTO audit_logs"));
  assert.ok(audit);
  assert.equal(audit.params[0], "admin-1");
  assert.equal(audit.params[2], "target-1");
  assert.deepEqual(JSON.parse(audit.params[3]), { role: "CUSTOMER" });
  assert.deepEqual(JSON.parse(audit.params[4]), { role: "STAFF" });
});

test("account recovery does not reveal whether an email exists when delivery fails", async () => {
  const { AccountSecurityService } = require("../src/services/accountSecurity.service");
  const queries = [];
  const existingUserService = new AccountSecurityService({
    pool: {
      async query(sql) {
        queries.push(sql);
        if (sql.includes("SELECT id, email FROM users")) return [[{ id: "user-1", email: "user@example.com" }], []];
        return [[], []];
      },
    },
    emailService: { async sendPasswordReset() { return { success: false }; } },
    publicAppUrl: "https://app.example",
  });
  const missingUserService = new AccountSecurityService({
    pool: { async query() { return [[], []]; } },
    emailService: { async sendPasswordReset() { throw new Error("must not send"); } },
    publicAppUrl: "https://app.example",
  });

  assert.deepEqual(await existingUserService.requestPasswordReset("user@example.com"), { accepted: true });
  assert.deepEqual(await missingUserService.requestPasswordReset("missing@example.com"), { accepted: true });
  assert.ok(queries.some((sql) => sql.includes("INSERT INTO password_reset_tokens")));
});
