const path = require("path");
const mysql = require(require.resolve("mysql2/promise", {
  paths: [process.cwd(), path.resolve(__dirname, "..", ".."), path.resolve(__dirname, "..", "..", "backend")],
}));
const { discoverMigrationFiles, loadMigration } = require("./migrationPlan");

const LOCK_NAME = "vietticket_schema_migrations";
const LEGACY_BASELINE_LAST = "006_pilot_security_and_delivery.sql";

function scopeMigrationSql(sql) {
  return String(sql)
    .replace(/^\s*CREATE DATABASE IF NOT EXISTS\s+`vietticket_db`[^;]*;\s*$/gim, "")
    .replace(/^\s*USE\s+`vietticket_db`\s*;\s*$/gim, "");
}

async function acquireMigrationLock(connection) {
  const [rows] = await connection.query("SELECT GET_LOCK(?, 30) AS acquired", [LOCK_NAME]);
  if (Number(rows[0]?.acquired) !== 1) throw new Error("Could not acquire database migration lock");
}

async function releaseMigrationLock(connection) {
  await connection.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]);
}

async function legacyPilotSchemaIsComplete(connection) {
  const [tables] = await connection.query(
    `SELECT COUNT(DISTINCT table_name) AS count FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN
     ('users','refresh_sessions','scanner_devices','staff_gate_assignments','offline_scan_receipts','webhook_logs')`
  );
  const [columns] = await connection.query(
    `SELECT COUNT(*) AS count FROM information_schema.columns
     WHERE table_schema = DATABASE() AND
       ((table_name = 'orders' AND column_name = 'payos_order_code') OR
        (table_name = 'outbox_events' AND column_name IN ('next_retry_at','processing_started_at','last_error','dead_lettered_at')) OR
        (table_name = 'rtts' AND column_name = 'pending_owner_wallet'))`
  );
  const [indexes] = await connection.query(
    `SELECT COUNT(DISTINCT CONCAT(table_name, ':', index_name)) AS count FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND
       ((table_name = 'payments' AND index_name = 'uq_payments_transaction') OR
        (table_name = 'orders' AND index_name = 'uq_orders_payos_code') OR
        (table_name = 'checkins' AND index_name = 'idx_checkins_event'))`
  );
  return Number(tables[0]?.count) === 6 && Number(columns[0]?.count) === 6 && Number(indexes[0]?.count) === 3;
}

async function baselineLegacyPilotSchema(connection, directory, files) {
  const [history] = await connection.query("SELECT COUNT(*) AS count FROM schema_migrations");
  if (Number(history[0]?.count) !== 0 || !(await legacyPilotSchemaIsComplete(connection))) return false;
  const baselineFiles = files.filter((version) => version <= LEGACY_BASELINE_LAST);
  for (const version of baselineFiles) {
    const migration = loadMigration(directory, version);
    await connection.query(
      "INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)",
      [migration.version, migration.checksum]
    );
  }
  console.log(`Baselined legacy schema through ${LEGACY_BASELINE_LAST}`);
  return true;
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "vietticket_db",
    multipleStatements: true,
  });
  let locked = false;
  try {
    await acquireMigrationLock(connection);
    locked = true;
    await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(191) PRIMARY KEY, checksum CHAR(64) NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`);
    const dir = path.join(__dirname, "..", "migrations");
    const files = discoverMigrationFiles(dir);
    await baselineLegacyPilotSchema(connection, dir, files);
    for (const version of files) {
      const { sql, checksum } = loadMigration(dir, version);
      const [rows] = await connection.query("SELECT checksum FROM schema_migrations WHERE version = ?", [version]);
      if (rows.length) {
        if (rows[0].checksum !== checksum) throw new Error(`Applied migration was modified: ${version}`);
        continue;
      }
      await connection.query(scopeMigrationSql(sql));
      await connection.query("INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)", [version, checksum]);
      console.log(`Applied ${version}`);
    }
  } finally {
    if (locked) await releaseMigrationLock(connection);
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = {
  main,
  acquireMigrationLock,
  releaseMigrationLock,
  legacyPilotSchemaIsComplete,
  baselineLegacyPilotSchema,
  scopeMigrationSql,
};
