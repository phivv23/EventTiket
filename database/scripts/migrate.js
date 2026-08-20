const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mysql = require("mysql2/promise");

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "vietticket_db",
    multipleStatements: true,
  });
  try {
    await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(191) PRIMARY KEY, checksum CHAR(64) NOT NULL, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`);
    const dir = path.join(__dirname, "..", "migrations");
    const files = fs.readdirSync(dir).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
    for (const version of files) {
      const sql = fs.readFileSync(path.join(dir, version), "utf8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");
      const [rows] = await connection.query("SELECT checksum FROM schema_migrations WHERE version = ?", [version]);
      if (rows.length) {
        if (rows[0].checksum !== checksum) throw new Error(`Applied migration was modified: ${version}`);
        continue;
      }
      await connection.query(sql);
      await connection.query("INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)", [version, checksum]);
      console.log(`Applied ${version}`);
    }
  } finally {
    await connection.end();
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
