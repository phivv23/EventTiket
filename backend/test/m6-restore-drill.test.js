const test = require("node:test");
const assert = require("node:assert/strict");

test("M6 restore drill accepts only isolated disposable Docker resource names", () => {
  const { assertSafeResourceName } = require("../../database/scripts/restoreDrill");
  assert.equal(assertSafeResourceName("vietticket-m6-drill-source-a1b2c3"), true);
  for (const unsafe of ["mysql", "vietticket-production", "vietticket-m6-drill-", "../vietticket-m6-drill-source-a"]) {
    assert.throws(() => assertSafeResourceName(unsafe), /unsafe/i);
  }
});

test("M6 restore report enforces schema, sentinel, immutable audit and RTO gates", () => {
  const { buildDrillReport } = require("../../database/scripts/restoreDrill");
  const report = buildDrillReport({ migrationCount: 12, sentinelCount: 1, auditTriggerCount: 2, rtoSeconds: 42, snapshotLagSeconds: 0 });
  assert.equal(report.status, "PASS");
  assert.equal(report.rpoTargetSeconds, 300);
  assert.equal(report.rtoTargetSeconds, 3600);
  assert.equal(report.plaintextBackupPersisted, false);
  assert.throws(() => buildDrillReport({ migrationCount: 11, sentinelCount: 1, auditTriggerCount: 2, rtoSeconds: 1, snapshotLagSeconds: 0 }), /migration/i);
  assert.throws(() => buildDrillReport({ migrationCount: 12, sentinelCount: 1, auditTriggerCount: 2, rtoSeconds: 3601, snapshotLagSeconds: 0 }), /RTO/i);
});

test("M6 restore drill defines its own MySQL healthcheck instead of assuming image metadata", () => {
  const { buildMysqlContainerArgs } = require("../../database/scripts/restoreDrill");
  const args = buildMysqlContainerArgs({ name: "vietticket-m6-drill-source-a1b2c3", network: "vietticket-m6-drill-net-a1b2c3", password: "test", database: "vietticket_drill", image: "mysql:8.0.39" });
  assert.ok(args.includes("--health-cmd"));
  assert.ok(args.some((value) => /mysqladmin ping/.test(value)));
  assert.ok(args.includes("--health-start-period=10s"));
  assert.doesNotMatch(args.join(" "), /-p test|--publish|-v |--volume/);
});

test("M6 migration runner keeps fresh installs inside the configured database", () => {
  const { scopeMigrationSql } = require("../../database/scripts/migrate");
  const legacy = "CREATE DATABASE IF NOT EXISTS `vietticket_db` CHARACTER SET utf8mb4;\nUSE `vietticket_db`;\nCREATE TABLE example (id INT);";
  const scoped = scopeMigrationSql(legacy);
  assert.doesNotMatch(scoped, /CREATE DATABASE/i);
  assert.doesNotMatch(scoped, /USE `vietticket_db`/i);
  assert.match(scoped, /CREATE TABLE example/);
});

test("M6 restore drill normalizes only the invalid trigger terminator emitted by mysqldump", () => {
  const { normalizeMysqlDump } = require("../../database/scripts/restoreDrill");
  const invalid = Buffer.from([
    "DELIMITER ;;",
    "/*!50003 CREATE*/ /*!50017 DEFINER=`root`@`%`*/ /*!50003 TRIGGER `block_audit_logs_update` BEFORE UPDATE ON `audit_logs` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'immutable'; */;;",
    "DELIMITER ;",
    "INSERT INTO example VALUES ('keep; */;; exactly');",
  ].join("\n"));
  const normalized = normalizeMysqlDump(invalid).toString("utf8");
  assert.match(normalized, /MESSAGE_TEXT = 'immutable' \*\/;;/);
  assert.doesNotMatch(normalized, /MESSAGE_TEXT = 'immutable'; \*\/;;/);
  assert.match(normalized, /INSERT INTO example VALUES \('keep; \*\/;; exactly'\);/);
});
