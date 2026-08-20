const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");
const emailService = require("./email.service");
const { issueOneTimeToken, hashOneTimeToken } = require("../security/oneTimeToken");
const logger = require("../utils/logger");

const ALLOWED_ROLES = new Set(["ADMIN", "ORGANIZER", "STAFF", "CUSTOMER"]);

class AccountSecurityService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.emailService = options.emailService || emailService;
    this.bcrypt = options.bcrypt || bcrypt;
    this.publicAppUrl = String(options.publicAppUrl || process.env.PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
  }

  async createEmailVerificationToken({ userId, email }, connection = this.pool) {
    const { rawToken, tokenHash } = issueOneTimeToken();
    await connection.query(
      "UPDATE email_verification_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL",
      [userId]
    );
    await connection.query(
      `INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 24 HOUR))`,
      [uuidv4(), userId, tokenHash]
    );
    const verificationUrl = `${this.publicAppUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;
    const delivery = await this.emailService.sendEmailVerification(email, verificationUrl);
    if (delivery && delivery.success === false) throw new Error("Verification email delivery failed");
    return { expiresIn: "24h" };
  }

  async verifyEmail(rawToken) {
    const tokenHash = hashOneTimeToken(rawToken);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [tokens] = await connection.query(
        `SELECT t.id, t.user_id, u.email_verified
         FROM email_verification_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND t.used_at IS NULL AND t.expires_at > NOW()
           AND u.status = 'PENDING_VERIFICATION'
         FOR UPDATE`,
        [tokenHash]
      );
      if (!tokens.length) throw Object.assign(new Error("Verification token is invalid or expired"), { statusCode: 400 });
      const token = tokens[0];
      await connection.query("UPDATE email_verification_tokens SET used_at = NOW() WHERE id = ?", [token.id]);
      await connection.query("UPDATE users SET email_verified = 1, status = 'ACTIVE' WHERE id = ?", [token.user_id]);
      await connection.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, before_state, after_state)
         VALUES (UUID(), ?, 'EMAIL_VERIFIED', 'USER', ?, ?, ?)`,
        [token.user_id, token.user_id, JSON.stringify({ emailVerified: Boolean(token.email_verified) }), JSON.stringify({ emailVerified: true })]
      );
      await connection.commit();
      return { verified: true };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async requestEmailVerification(email) {
    const [users] = await this.pool.query(
      "SELECT id, email, email_verified FROM users WHERE email = ? AND status = 'PENDING_VERIFICATION' LIMIT 1",
      [email]
    );
    if (!users.length || users[0].email_verified) return { accepted: true };
    try {
      await this.createEmailVerificationToken({ userId: users[0].id, email: users[0].email });
    } catch (error) {
      logger.warn("Email verification delivery failed", { userId: users[0].id, error: error.message });
    }
    return { accepted: true };
  }

  async requestPasswordReset(email) {
    const [users] = await this.pool.query("SELECT id, email FROM users WHERE email = ? LIMIT 1", [email]);
    if (!users.length) return { accepted: true };
    const user = users[0];
    const { rawToken, tokenHash } = issueOneTimeToken();
    await this.pool.query("UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL", [user.id]);
    await this.pool.query(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
      [uuidv4(), user.id, tokenHash]
    );
    const resetUrl = `${this.publicAppUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
    try {
      const delivery = await this.emailService.sendPasswordReset(user.email, resetUrl);
      if (delivery && delivery.success === false) throw new Error("Password reset email delivery failed");
    } catch (error) {
      logger.warn("Password reset delivery failed", { userId: user.id, error: error.message });
    }
    return { accepted: true };
  }

  async resetPassword(rawToken, password) {
    const tokenHash = hashOneTimeToken(rawToken);
    const passwordHash = await this.bcrypt.hash(password, 12);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [tokens] = await connection.query(
        `SELECT id, user_id FROM password_reset_tokens
         WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()
         FOR UPDATE`,
        [tokenHash]
      );
      if (!tokens.length) throw Object.assign(new Error("Password reset token is invalid or expired"), { statusCode: 400 });
      const token = tokens[0];
      await connection.query("UPDATE users SET password_hash = ? WHERE id = ?", [passwordHash, token.user_id]);
      await connection.query("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = ?", [token.id]);
      await connection.query("UPDATE refresh_sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL", [token.user_id]);
      await connection.query(
        `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, after_state)
         VALUES (UUID(), ?, 'PASSWORD_RESET', 'USER', ?, ?)`,
        [token.user_id, token.user_id, JSON.stringify({ sessionsRevoked: true })]
      );
      await connection.commit();
      return { reset: true };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async revokeAllSessions(userId, context = {}) {
    const [result] = await this.pool.query(
      "UPDATE refresh_sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL",
      [userId]
    );
    await this.pool.query(
      `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, after_state, request_id, ip_address)
       VALUES (UUID(), ?, 'ALL_SESSIONS_REVOKED', 'USER', ?, ?, ?, ?)`,
      [userId, userId, JSON.stringify({ revokedCount: Number(result.affectedRows || 0) }), context.requestId || null, context.ipAddress || null]
    );
    return { revoked: true, count: Number(result.affectedRows || 0) };
  }

  async updateUserRole({ actorUserId, targetUserId, role, requestId, ipAddress }) {
    if (!ALLOWED_ROLES.has(role)) throw Object.assign(new Error("Invalid role"), { statusCode: 400 });
    if (actorUserId === targetUserId && role !== "ADMIN") {
      throw Object.assign(new Error("Administrators cannot remove their own admin role"), { statusCode: 409 });
    }
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [users] = await connection.query("SELECT id, role FROM users WHERE id = ? FOR UPDATE", [targetUserId]);
      if (!users.length) throw Object.assign(new Error("User not found"), { statusCode: 404 });
      const previousRole = users[0].role;
      if (previousRole !== role) {
        await connection.query("UPDATE users SET role = ? WHERE id = ?", [role, targetUserId]);
        await connection.query(
          `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, before_state, after_state, request_id, ip_address)
           VALUES (UUID(), ?, 'USER_ROLE_CHANGED', ?, ?, ?, ?, ?, ?)`,
          [actorUserId, "USER", targetUserId, JSON.stringify({ role: previousRole }), JSON.stringify({ role }), requestId || null, ipAddress || null]
        );
      }
      await connection.commit();
      return { userId: targetUserId, previousRole, role };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

const accountSecurityService = new AccountSecurityService();

module.exports = accountSecurityService;
module.exports.AccountSecurityService = AccountSecurityService;
