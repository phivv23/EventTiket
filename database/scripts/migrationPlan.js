const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function discoverMigrationFiles(directory) {
  return fs.readdirSync(directory).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
}

function migrationChecksum(sql) {
  return crypto.createHash("sha256").update(sql).digest("hex");
}

function loadMigration(directory, version) {
  const sql = fs.readFileSync(path.join(directory, version), "utf8");
  return { version, sql, checksum: migrationChecksum(sql) };
}

module.exports = { discoverMigrationFiles, migrationChecksum, loadMigration };
