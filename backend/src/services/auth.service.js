const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { v4: uuidv4 } = require("uuid");
const { ethers } = require("ethers");
const pool = require("../config/database");
const { encryptSecret } = require("../security/secretEncryption");
const accountSecurityService = require("./accountSecurity.service");
const { createHttpError } = require("../utils/httpError");
require("dotenv").config();

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || JWT_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN || process.env.JWT_EXPIRES_IN || "15m";
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || "30d";
const JWT_ISSUER = process.env.JWT_ISSUER || "vietticket-auth";
const JWT_AUDIENCE = process.env.JWT_AUDIENCE || "vietticket-api";

class AuthService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.bcrypt = options.bcrypt || bcrypt;
    this.jwt = options.jwt || jwt;
    this.ethers = options.ethers || ethers;
    this.encryptSecret = options.encryptSecret || encryptSecret;
    this.accountSecurityService = options.accountSecurityService || accountSecurityService;
    this.jwtAccessSecret = options.jwtAccessSecret || JWT_ACCESS_SECRET;
    this.jwtRefreshSecret = options.jwtRefreshSecret || JWT_REFRESH_SECRET;
    this.jwtIssuer = options.jwtIssuer || JWT_ISSUER;
    this.jwtAudience = options.jwtAudience || JWT_AUDIENCE;
  }

  async generateTokens({ userId, email, role, walletAddress }, connection = this.pool) {
    const token = this.jwt.sign(
      { userId, type: "access" },
      this.jwtAccessSecret,
      { expiresIn: JWT_EXPIRES_IN, algorithm: "HS256", issuer: this.jwtIssuer, audience: this.jwtAudience }
    );
    const sessionId = uuidv4();
    const refreshToken = this.jwt.sign(
      { userId, type: "refresh", sessionId },
      this.jwtRefreshSecret,
      { expiresIn: JWT_REFRESH_EXPIRES_IN, algorithm: "HS256", issuer: this.jwtIssuer, audience: this.jwtAudience }
    );
    const refreshHash = require("crypto").createHash("sha256").update(refreshToken).digest("hex");
    await connection.query(
      `INSERT INTO refresh_sessions (id, user_id, token_hash, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 30 DAY))`,
      [sessionId, userId, refreshHash]
    );
    return { token, refreshToken };
  }

  async register({ email, password, fullName, phone, role }) {
    // Check if user exists
    const [existing] = await this.pool.query("SELECT id FROM users WHERE email = ?", [email]);
    if (existing.length > 0) {
      throw createHttpError(409, "Email already registered", "EMAIL_ALREADY_REGISTERED");
    }

    const userId = "usr-" + uuidv4().slice(0, 8);
    const passwordHash = await this.bcrypt.hash(password, 12);

    // Create custodial wallet and encrypt its private key
    const randomWallet = this.ethers.Wallet.createRandom();
    const walletId = "wal-" + uuidv4().slice(0, 8);
    const encryptedPrivateKey = this.encryptSecret(randomWallet.privateKey, "wallet");

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();

      await connection.query(
        "INSERT INTO users (id, email, password_hash, full_name, phone, role, status, email_verified) VALUES (?, ?, ?, ?, ?, ?, 'PENDING_VERIFICATION', 0)",
        [userId, email, passwordHash, fullName, phone, "CUSTOMER"]
      );

      await connection.query(
        "INSERT INTO wallets (id, user_id, address, wallet_type, encrypted_private_key, is_smart_account) VALUES (?, ?, ?, 'CUSTODIAL', ?, 1)",
        [walletId, userId, randomWallet.address, encryptedPrivateKey]
      );

      await connection.commit();

      let verificationDelivery = true;
      try {
        await this.accountSecurityService.createEmailVerificationToken({ userId, email }, connection);
      } catch {
        verificationDelivery = false;
      }

      return {
        user: { id: userId, email, fullName, role: "CUSTOMER", walletAddress: randomWallet.address },
        verificationRequired: true,
        verificationDelivery,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  async login(emailOrData, optionalPassword) {
    const email = typeof emailOrData === "object" ? emailOrData.email : emailOrData;
    const password = typeof emailOrData === "object" ? emailOrData.password : optionalPassword;

    const [users] = await this.pool.query(
      "SELECT u.*, w.address as wallet_address FROM users u LEFT JOIN wallets w ON u.id = w.user_id WHERE u.email = ?",
      [email]
    );

    if (users.length === 0) {
      throw createHttpError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }

    const user = users[0];
    const isMatch = await this.bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      throw createHttpError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }
    if (user.status === "PENDING_VERIFICATION") {
      throw createHttpError(403, "Email verification is required", "EMAIL_VERIFICATION_REQUIRED");
    }
    if (user.status !== "ACTIVE") throw createHttpError(403, "Account is inactive", "ACCOUNT_INACTIVE");

    const tokens = await this.generateTokens({
      userId: user.id,
      email: user.email,
      role: user.role,
      walletAddress: user.wallet_address,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        walletAddress: user.wallet_address,
      },
      token: tokens.token,
      refreshToken: tokens.refreshToken,
    };
  }

  async refreshAccessToken(refreshToken) {
    if (!refreshToken) {
      throw new Error("Refresh token is required");
    }

    let decoded;
    try {
      decoded = this.jwt.verify(refreshToken, this.jwtRefreshSecret, { algorithms: ["HS256"], issuer: this.jwtIssuer, audience: this.jwtAudience });
    } catch (err) {
      throw new Error("Invalid or expired refresh token");
    }

    if (decoded.type !== "refresh" || !decoded.userId || !decoded.sessionId) {
      throw new Error("Invalid refresh token payload");
    }

    const tokenHash = require("crypto").createHash("sha256").update(refreshToken).digest("hex");
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [sessions] = await connection.query(
        `SELECT id FROM refresh_sessions WHERE id = ? AND user_id = ? AND token_hash = ?
         AND revoked_at IS NULL AND expires_at > NOW() FOR UPDATE`,
        [decoded.sessionId, decoded.userId, tokenHash]
      );
      if (!sessions.length) throw new Error("Refresh token has been revoked or reused");

      const [users] = await connection.query(
        "SELECT u.*, w.address as wallet_address FROM users u LEFT JOIN wallets w ON u.id = w.user_id WHERE u.id = ? AND u.status = 'ACTIVE'",
        [decoded.userId]
      );
      if (users.length === 0) throw new Error("User not found or account inactive");

      const user = users[0];
      await connection.query("UPDATE refresh_sessions SET revoked_at = NOW() WHERE id = ?", [decoded.sessionId]);
      const tokens = await this.generateTokens({
        userId: user.id,
        email: user.email,
        role: user.role,
        walletAddress: user.wallet_address,
      }, connection);
      await connection.commit();
      return {
        user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, walletAddress: user.wallet_address },
        token: tokens.token,
        refreshToken: tokens.refreshToken,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  async logout(refreshToken) {
    if (!refreshToken) return false;
    let decoded;
    try {
      decoded = this.jwt.verify(refreshToken, this.jwtRefreshSecret, { algorithms: ["HS256"], issuer: this.jwtIssuer, audience: this.jwtAudience });
    } catch {
      return false;
    }
    if (decoded.type !== "refresh" || !decoded.userId || !decoded.sessionId) return false;
    const tokenHash = require("crypto").createHash("sha256").update(refreshToken).digest("hex");
    const [result] = await this.pool.query(
      `UPDATE refresh_sessions SET revoked_at = NOW()
       WHERE id = ? AND user_id = ? AND token_hash = ? AND revoked_at IS NULL`,
      [decoded.sessionId, decoded.userId, tokenHash]
    );
    return Number(result.affectedRows || 0) > 0;
  }

  async getProfile(userId) {
    const [users] = await this.pool.query(
      "SELECT u.id, u.email, u.full_name, u.phone, u.role, u.status, w.address as wallet_address, w.wallet_type FROM users u LEFT JOIN wallets w ON u.id = w.user_id WHERE u.id = ?",
      [userId]
    );
    if (users.length === 0) throw new Error("User not found");
    const u = users[0];
    return {
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      full_name: u.full_name,
      phone: u.phone,
      role: u.role,
      status: u.status,
      walletAddress: u.wallet_address || null,
      wallet_address: u.wallet_address || null,
      walletType: u.wallet_type || "CUSTODIAL",
    };
  }

  async getHouseholdInfo(userId) {
    // Check if user is head or member of any household
    const [households] = await this.pool.query(
      `SELECT h.*, u.full_name as head_name, u.email as head_email
       FROM households h
       JOIN users u ON h.head_user_id = u.id
       LEFT JOIN household_members hm ON h.id = hm.household_id
       WHERE h.head_user_id = ? OR hm.user_id = ?
       LIMIT 1`,
      [userId, userId]
    );

    if (households.length === 0) {
      return {
        hasHousehold: false,
        household: null,
        members: [],
        quota: { maxTickets: 4, usedTickets: 0, remaining: 4 },
      };
    }

    const household = households[0];
    const [members] = await this.pool.query(
      `SELECT hm.*, u.full_name, u.email, u.phone
       FROM household_members hm
       JOIN users u ON hm.user_id = u.id
       WHERE hm.household_id = ?`,
      [household.id]
    );

    // Calculate household total purchases
    const userIds = [household.head_user_id, ...members.map((m) => m.user_id)];
    const [purchases] = await this.pool.query(
      `SELECT COUNT(*) as total_bought
       FROM orders
       WHERE user_id IN (?) AND status IN ('PAID', 'PENDING')`,
      [userIds]
    );

    const used = purchases[0]?.total_bought || 0;
    return {
      hasHousehold: true,
      household,
      members,
      quota: {
        maxTickets: 4,
        usedTickets: used,
        remaining: Math.max(0, 4 - used),
      },
    };
  }

  async getAllUsers() {
    const [users] = await this.pool.query(
      "SELECT u.id, u.email, u.full_name, u.role, w.address as wallet_address FROM users u LEFT JOIN wallets w ON u.id = w.user_id ORDER BY u.created_at ASC"
    );
    return users;
  }
}

const authService = new AuthService();

module.exports = authService;
module.exports.AuthService = AuthService;
