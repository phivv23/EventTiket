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

const REQUIRED_M2_TABLES = [
  "order_status_history",
  "ledger_transactions",
  "ledger_entries",
  "refunds",
  "payouts",
  "operational_issues",
];

const REQUIRED_M3_TABLES = [
  "blockchain_transaction_attempts",
  "relayer_nonces",
  "blockchain_circuit_breakers",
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
      [[...REQUIRED_M1_TABLES, ...REQUIRED_M2_TABLES, ...REQUIRED_M3_TABLES]]
    );
    const [m3Columns] = await connection.query(
      `SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema = DATABASE()
       AND table_name = 'blockchain_transactions'
       AND column_name IN ('event_key','nonce','receipt_block_hash','release_id','result_payload')`
    );

    const appliedCount = Number(history[0]?.count);
    const tableCount = Number(tables[0]?.count);
    const requiredTableCount = REQUIRED_M1_TABLES.length + REQUIRED_M2_TABLES.length + REQUIRED_M3_TABLES.length;
    if (appliedCount < 9) throw new Error(`Expected at least 9 migrations, found ${appliedCount}`);
    if (tableCount !== requiredTableCount) {
      throw new Error(`Expected ${requiredTableCount} M1/M2/M3 tables, found ${tableCount}`);
    }
    if (Number(m3Columns[0]?.count) !== 5) throw new Error("M3 blockchain transaction lifecycle columns are incomplete");

    console.log(`Migration verification passed: ${appliedCount} migrations, ${tableCount} M1/M2/M3 tables`);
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

module.exports = { REQUIRED_M1_TABLES, REQUIRED_M2_TABLES, REQUIRED_M3_TABLES, main };
