const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const RESOURCE_PATTERN = /^vietticket-m6-drill-(?:source|target|net)-[a-f0-9]{6,16}$/;

function assertSafeResourceName(name) {
  if (!RESOURCE_PATTERN.test(String(name || ""))) throw new Error("Unsafe restore drill Docker resource name");
  return true;
}

function buildDrillReport({ migrationCount, sentinelCount, auditTriggerCount, rtoSeconds, snapshotLagSeconds }) {
  if (Number(migrationCount) < 12) throw new Error("Restore drill migration history is incomplete");
  if (Number(sentinelCount) !== 1) throw new Error("Restore drill sentinel was not restored exactly once");
  if (Number(auditTriggerCount) !== 2) throw new Error("Restore drill immutable audit triggers are incomplete");
  if (Number(rtoSeconds) > 3600) throw new Error("Restore drill exceeded the 60 minute RTO");
  if (Number(snapshotLagSeconds) > 300) throw new Error("Restore drill exceeded the 5 minute RPO simulation window");
  return {
    status: "PASS",
    migrationCount: Number(migrationCount),
    sentinelCount: Number(sentinelCount),
    auditTriggerCount: Number(auditTriggerCount),
    rtoSeconds: Number(rtoSeconds),
    snapshotLagSeconds: Number(snapshotLagSeconds),
    rpoTargetSeconds: 300,
    rtoTargetSeconds: 3600,
    plaintextBackupPersisted: false,
  };
}

function buildMysqlContainerArgs({ name, network, password, database, image }) {
  assertSafeResourceName(name);
  assertSafeResourceName(network);
  return ["run", "-d", "--name", name, "--network", network,
    "--health-cmd", 'mysqladmin ping -h 127.0.0.1 -uroot -p"$MYSQL_ROOT_PASSWORD" --silent',
    "--health-interval=2s", "--health-timeout=3s", "--health-retries=30", "--health-start-period=10s",
    "-e", `MYSQL_ROOT_PASSWORD=${password}`, "-e", `MYSQL_DATABASE=${database}`, image];
}

function normalizeMysqlDump(dump) {
  const source = Buffer.isBuffer(dump) ? dump.toString("utf8") : String(dump || "");
  const normalized = source.split(/(\r?\n)/).map((part) => {
    if (!part.includes("/*!50003 TRIGGER ") || !part.endsWith("; */;;")) return part;
    return `${part.slice(0, -6)} */;;`;
  }).join("");
  return Buffer.from(normalized, "utf8");
}

function docker(args, { input, binary = false, allowFailure = false, label = "docker_step" } = {}) {
  const result = spawnSync("docker", args, {
    input,
    encoding: binary ? null : "utf8",
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) throw new Error("Docker is unavailable for the restore drill");
  if (result.status !== 0 && !allowFailure) {
    const diagnostic = process.env.DRILL_DEBUG === "1"
      ? String(result.stderr || "").replace(/-p\S+/g, "-p[REDACTED]").replace(/[0-9a-f]{48}/gi, "[REDACTED]").slice(-2000).trim()
      : "";
    throw new Error(`An isolated Docker restore drill step failed: ${label}${diagnostic ? `\n${diagnostic}` : ""}`);
  }
  return result;
}

function waitHealthy(containerName, timeoutMs = 90000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = docker(["inspect", "--format={{.State.Health.Status}}", containerName], { allowFailure: true });
    if (String(result.stdout || "").trim() === "healthy") return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  throw new Error("Isolated MySQL container did not become healthy");
}

function removeResource(kind, name) {
  assertSafeResourceName(name);
  if (kind === "container") docker(["rm", "-f", name], { allowFailure: true });
  else docker(["network", "rm", name], { allowFailure: true });
}

function runRestoreDrill() {
  const suffix = crypto.randomBytes(4).toString("hex");
  const source = `vietticket-m6-drill-source-${suffix}`;
  const target = `vietticket-m6-drill-target-${suffix}`;
  const network = `vietticket-m6-drill-net-${suffix}`;
  [source, target, network].forEach(assertSafeResourceName);
  const password = crypto.randomBytes(24).toString("hex");
  const database = "vietticket_drill";
  const backendImage = process.env.DRILL_BACKEND_IMAGE || "vietticket-backend:m6-drill";
  const mysqlImage = process.env.DRILL_MYSQL_IMAGE || "mysql:8.0.39";
  try {
    docker(["network", "create", network], { label: "create_network" });
    docker(buildMysqlContainerArgs({ name: source, network, password, database, image: mysqlImage }), { label: "start_source" });
    waitHealthy(source);
    docker(["run", "--rm", "--network", network,
      "-e", `DB_HOST=${source}`, "-e", "DB_PORT=3306", "-e", "DB_USER=root",
      "-e", `DB_PASSWORD=${password}`, "-e", `DB_NAME=${database}`,
      backendImage, "node", "database/scripts/migrate.js"], { label: "migrate_source" });
    docker(["exec", source, "sh", "-lc",
      'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -e "CREATE TABLE restore_drill_sentinel (id INT PRIMARY KEY, snapshot_epoch BIGINT NOT NULL); INSERT INTO restore_drill_sentinel VALUES (1, UNIX_TIMESTAMP());"'], { label: "write_sentinel" });

    const rawDump = docker(["exec", source, "sh", "-lc",
      'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers "$MYSQL_DATABASE"'], { binary: true, label: "dump_source" }).stdout;
    if (!rawDump || rawDump.length < 1024) throw new Error("Restore drill dump is unexpectedly empty");
    const dump = normalizeMysqlDump(rawDump);

    const restoreStarted = Date.now();
    docker(buildMysqlContainerArgs({ name: target, network, password, database, image: mysqlImage }), { label: "start_target" });
    waitHealthy(target);
    docker(["exec", "-i", target, "sh", "-lc", 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'], { input: dump, binary: true, label: "restore_target" });
    const verification = docker(["exec", target, "sh", "-lc",
      'mysql -N -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -e "SELECT (SELECT COUNT(*) FROM schema_migrations), (SELECT COUNT(*) FROM restore_drill_sentinel), (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema=DATABASE() AND trigger_name IN (\'block_audit_logs_update\',\'block_audit_logs_delete\')), UNIX_TIMESTAMP()-(SELECT snapshot_epoch FROM restore_drill_sentinel WHERE id=1);"'], { label: "verify_target" });
    const [migrationCount, sentinelCount, auditTriggerCount, snapshotLagSeconds] = String(verification.stdout || "").trim().split(/\s+/).map(Number);
    return buildDrillReport({
      migrationCount,
      sentinelCount,
      auditTriggerCount,
      snapshotLagSeconds,
      rtoSeconds: Math.ceil((Date.now() - restoreStarted) / 1000),
    });
  } finally {
    removeResource("container", source);
    removeResource("container", target);
    removeResource("network", network);
  }
}

if (require.main === module) {
  try {
    process.stdout.write(`${JSON.stringify(runRestoreDrill(), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { assertSafeResourceName, buildDrillReport, buildMysqlContainerArgs, normalizeMysqlDump, runRestoreDrill };
