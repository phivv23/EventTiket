class RuntimeLifecycle {
  constructor() { this.state = "starting"; }
  markReady() { if (this.state !== "draining") this.state = "ready"; }
  beginDrain() { this.state = "draining"; }
  status() { return this.state; }
}

function createReadinessCheck({ pool, redis, lifecycle, expectedSchemaVersion }) {
  if (!pool || !redis || !lifecycle || !expectedSchemaVersion) throw new Error("Readiness dependencies and schema version are required");
  return async () => {
    if (lifecycle.status() !== "ready") return { ready: false, reason: lifecycle.status() };
    try {
      const [schemaResult, redisResult] = await Promise.all([
        pool.query("SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1"),
        redis.ping(),
      ]);
      const rows = schemaResult[0] || [];
      if (rows[0]?.version !== expectedSchemaVersion) return { ready: false, reason: "schema_not_ready" };
      if (redisResult !== "PONG") return { ready: false, reason: "dependency_unavailable" };
      return { ready: true, reason: null };
    } catch {
      return { ready: false, reason: "dependency_unavailable" };
    }
  };
}

const runtimeLifecycle = new RuntimeLifecycle();
module.exports = { RuntimeLifecycle, createReadinessCheck, runtimeLifecycle };
