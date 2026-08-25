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

const REQUIRED_M4_TABLES = [
  "scanner_devices",
  "staff_gate_assignments",
  "offline_scan_receipts",
  "offline_catalogs",
  "checkin_attempts",
];

const REQUIRED_M5_TABLES = [
  "resale_orders",
  "resale_payment_attempts",
  "resale_payments",
  "resale_webhook_receipts",
  "resale_refunds",
  "resale_payouts",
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
      [[...REQUIRED_M1_TABLES, ...REQUIRED_M2_TABLES, ...REQUIRED_M3_TABLES, ...REQUIRED_M4_TABLES, ...REQUIRED_M5_TABLES]]
    );
    const [m3Columns] = await connection.query(
      `SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema = DATABASE()
       AND table_name = 'blockchain_transactions'
       AND column_name IN ('event_key','nonce','receipt_block_hash','release_id','result_payload')`
    );
    const [m4Columns] = await connection.query(
      `SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema = DATABASE()
       AND (table_name, column_name) IN (
         ('scanner_devices','public_key_pem'), ('scanner_devices','revoked_at'),
         ('scanner_devices','last_sequence'), ('offline_scan_receipts','device_signature'),
         ('offline_scan_receipts','catalog_revision'), ('offline_scan_receipts','correlation_id'),
         ('checkin_attempts','scan_id'), ('checkin_attempts','result'),
         ('offline_catalogs','catalog_hash'), ('offline_catalogs','signed_payload')
       )`
    );
    const [m5Columns] = await connection.query(
      `SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema = DATABASE()
       AND (table_name, column_name) IN (
         ('resale_orders','seller_net_amount'), ('resale_orders','organizer_royalty_amount'),
         ('resale_orders','payout_status'), ('resale_orders','status_version'),
         ('listings','reserved_order_id'), ('listings','status_version'),
         ('listings','chain_listing_id'), ('listings','pending_action')
       )`
    );

    const appliedCount = Number(history[0]?.count);
    const tableCount = Number(tables[0]?.count);
    const requiredTableCount = REQUIRED_M1_TABLES.length + REQUIRED_M2_TABLES.length + REQUIRED_M3_TABLES.length + REQUIRED_M4_TABLES.length + REQUIRED_M5_TABLES.length;
    const [auditTriggers] = await connection.query(
      `SELECT COUNT(*) AS count FROM information_schema.triggers
       WHERE trigger_schema = DATABASE() AND event_object_table = 'audit_logs'
         AND trigger_name IN ('block_audit_logs_update','block_audit_logs_delete')`
    );
    if (appliedCount < 12) throw new Error(`Expected at least 12 migrations, found ${appliedCount}`);
    if (tableCount !== requiredTableCount) {
      throw new Error(`Expected ${requiredTableCount} M1/M2/M3/M4 tables, found ${tableCount}`);
    }
    if (Number(m3Columns[0]?.count) !== 5) throw new Error("M3 blockchain transaction lifecycle columns are incomplete");
    if (Number(m4Columns[0]?.count) !== 10) throw new Error("M4 check-in security columns are incomplete");
    if (Number(m5Columns[0]?.count) !== 8) throw new Error("M5 marketplace settlement columns are incomplete");
    if (Number(auditTriggers[0]?.count) !== 2) throw new Error("audit_logs immutable triggers are incomplete");

    console.log(`Migration verification passed: ${appliedCount} migrations, ${tableCount} M1-M6 required tables`);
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

module.exports = { REQUIRED_M1_TABLES, REQUIRED_M2_TABLES, REQUIRED_M3_TABLES, REQUIRED_M4_TABLES, REQUIRED_M5_TABLES, main };
