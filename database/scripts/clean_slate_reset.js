const pool = require("../../backend/src/config/database");
const bcrypt = require("bcryptjs");
const { ethers } = require("ethers");
const { v4: uuidv4 } = require("uuid");

async function cleanSlateReset() {
  console.log("===============================================================");
  console.log("     VIETTICKET CHAIN - CLEAN SLATE PRODUCTION DATABASE RESET   ");
  console.log("===============================================================");

  const connection = await pool.getConnection();
  try {
    await connection.query("SET FOREIGN_KEY_CHECKS = 0;");

    console.log("1. Đang dọn dẹp các bảng dữ liệu thử nghiệm/mock...");
    const tablesToTruncate = [
      "checkins",
      "tickets",
      "listings",
      "transfers",
      "rtts",
      "rtbs",
      "payments",
      "order_items",
      "orders",
      "qr_sessions",
      "seats",
      "sections",
      "ticket_categories",
      "sales_phases",
      "event_resale_policies",
      "events",
      "venues",
      "organizer_settings",
      "household_members",
      "households",
      "blockchain_transactions",
      "outbox_events",
      "wallets",
      "users",
    ];

    for (const table of tablesToTruncate) {
      await connection.query(`TRUNCATE TABLE \`${table}\`;`);
    }
    console.log("   ✅ Đã dọn dẹp toàn bộ dữ liệu mock cũ.");

    console.log("2. Đang khởi tạo tài khoản Quản trị viên hệ thống (System Administrator)...");
    const adminPasswordHash = await bcrypt.hash("AdminPassword2026@", 10);
    const adminUserId = "usr-admin-" + uuidv4().slice(0, 8);
    const adminWallet = ethers.Wallet.createRandom();

    await connection.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone, role, status, email_verified, phone_verified)
       VALUES (?, 'admin@vietticket.vn', ?, 'Hệ Thống Quản Trị VietTicket', '0901234567', 'ADMIN', 'ACTIVE', 1, 1)`,
      [adminUserId, adminPasswordHash]
    );

    await connection.query(
      `INSERT INTO wallets (id, user_id, address, wallet_type, encrypted_private_key, status)
       VALUES (UUID(), ?, ?, 'CUSTODIAL', ?, 'ACTIVE')`,
      [adminUserId, adminWallet.address, adminWallet.privateKey]
    );

    console.log(`   ✅ Tạo thành công Quản trị viên:`);
    console.log(`      - Email: admin@vietticket.vn`);
    console.log(`      - Mật khẩu: AdminPassword2026@`);
    console.log(`      - Ví Gasless Admin: ${adminWallet.address}`);

    await connection.query("SET FOREIGN_KEY_CHECKS = 1;");

    console.log("\n===============================================================");
    console.log("      DATABASE SẠCH HOÀN TOÀN - SẴN SÀNG CHO SỰ KIỆN THẬT!     ");
    console.log("===============================================================\n");
    process.exit(0);
  } catch (err) {
    console.error("❌ Reset database thất bại:", err);
    process.exit(1);
  } finally {
    connection.release();
  }
}

cleanSlateReset();
