const path = require("path");

const mysql = require(require.resolve("mysql2/promise", {
  paths: [process.cwd(), path.resolve(__dirname, "..", ".."), path.resolve(__dirname, "..", "..", "backend")],
}));

const REQUIRED_M1_TABLES = [
  "payment_attempts",
  "webhook_receipts",
  "email_verification_tokens",
  "password_reset_tokens",
  "audit_logs",
];

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "vietticket_db",
  });

  try {
    const [history] = await connection.query("SELECT COUNT(*) AS count FROM schema_migrations");
    const [tables] = await connection.query(
      `SELECT COUNT(*) AS count FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name IN (?)`,
      [REQUIRED_M1_TABLES]
    );

    const appliedCount = Number(history[0]?.count);
    const tableCount = Number(tables[0]?.count);
    if (appliedCount < 7) throw new Error(`Expected at least 7 migrations, found ${appliedCount}`);
    if (tableCount !== REQUIRED_M1_TABLES.length) {
      throw new Error(`Expected ${REQUIRED_M1_TABLES.length} M1 tables, found ${tableCount}`);
    }

    console.log(`Migration verification passed: ${appliedCount} migrations, ${tableCount} M1 tables`);
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { REQUIRED_M1_TABLES, main };
