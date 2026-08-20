const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { v4: uuidv4 } = require("uuid");
const { ethers } = require("ethers");
const pool = require("../config/database");
const { encryptSecret } = require("../security/secretEncryption");
require("dotenv").config();

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || JWT_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN || process.env.JWT_EXPIRES_IN || "15m";
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || "30d";

class AuthService {
  async generateTokens({ userId, email, role, walletAddress }, connection = pool) {
    const token = jwt.sign(
      { userId, email, role, walletAddress },
      JWT_ACCESS_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );
    const sessionId = uuidv4();
    const refreshToken = jwt.sign(
      { userId, type: "refresh", sessionId },
      JWT_REFRESH_SECRET,
      { expiresIn: JWT_REFRESH_EXPIRES_IN }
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
    const [existing] = await pool.query("SELECT id FROM users WHERE email = ?", [email]);
    if (existing.length > 0) {
      throw new Error("Email already registered");
    }

    const userId = "usr-" + uuidv4().slice(0, 8);
    const passwordHash = await bcrypt.hash(password, 12);

    // Create custodial wallet and encrypt its private key
    const randomWallet = ethers.Wallet.createRandom();
    const walletId = "wal-" + uuidv4().slice(0, 8);
    const encryptedPrivateKey = encryptSecret(randomWallet.privateKey, "wallet");

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      await connection.query(
        "INSERT INTO users (id, email, password_hash, full_name, phone, role, status, email_verified) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', 1)",
        [userId, email, passwordHash, fullName, phone, "CUSTOMER"]
      );

      await connection.query(
        "INSERT INTO wallets (id, user_id, address, wallet_type, encrypted_private_key, is_smart_account) VALUES (?, ?, ?, 'CUSTODIAL', ?, 1)",
        [walletId, userId, randomWallet.address, encryptedPrivateKey]
      );

      await connection.commit();

      const tokens = await this.generateTokens({
        userId,
        email,
        role: "CUSTOMER",
        walletAddress: randomWallet.address,
      }, connection);

      return {
        user: { id: userId, email, fullName, role: "CUSTOMER", walletAddress: randomWallet.address },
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

  async login(emailOrData, optionalPassword) {
    const email = typeof emailOrData === "object" ? emailOrData.email : emailOrData;
    const password = typeof emailOrData === "object" ? emailOrData.password : optionalPassword;

    const [users] = await pool.query(
      "SELECT u.*, w.address as wallet_address FROM users u LEFT JOIN wallets w ON u.id = w.user_id WHERE u.email = ?",
      [email]
    );

    if (users.length === 0) {
      throw new Error("Invalid email or password");
    }

    const user = users[0];
    if (user.status !== "ACTIVE") throw new Error("Account is inactive");
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      throw new Error("Invalid email or password");
    }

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
      decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
    } catch (err) {
      throw new Error("Invalid or expired refresh token");
    }

    if (decoded.type !== "refresh" || !decoded.userId || !decoded.sessionId) {
      throw new Error("Invalid refresh token payload");
    }

    const tokenHash = require("crypto").createHash("sha256").update(refreshToken).digest("hex");
    const connection = await pool.getConnection();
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

  async logout(userId, refreshToken) {
    if (!refreshToken) return;
    const tokenHash = require("crypto").createHash("sha256").update(refreshToken).digest("hex");
    await pool.query(
      "UPDATE refresh_sessions SET revoked_at = NOW() WHERE user_id = ? AND token_hash = ? AND revoked_at IS NULL",
      [userId, tokenHash]
    );
  }

  async getProfile(userId) {
    const [users] = await pool.query(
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
    const [households] = await pool.query(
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
    const [members] = await pool.query(
      `SELECT hm.*, u.full_name, u.email, u.phone
       FROM household_members hm
       JOIN users u ON hm.user_id = u.id
       WHERE hm.household_id = ?`,
      [household.id]
    );

    // Calculate household total purchases
    const userIds = [household.head_user_id, ...members.map((m) => m.user_id)];
    const [purchases] = await pool.query(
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
    const [users] = await pool.query(
      "SELECT u.id, u.email, u.full_name, u.role, w.address as wallet_address FROM users u LEFT JOIN wallets w ON u.id = w.user_id ORDER BY u.created_at ASC"
    );
    return users;
  }
}

module.exports = new AuthService();
