class RuntimeLifecycle {
  constructor() { this.state = "starting"; }
  markReady() { if (this.state !== "draining") this.state = "ready"; }
  beginDrain() { this.state = "draining"; }
  status() { return this.state; }
}

function createReadinessCheck({ pool, redis, lifecycle, expectedSchemaVersion, timeoutMs = 1500 }) {
  if (!pool || !redis || !lifecycle || !expectedSchemaVersion) throw new Error("Readiness dependencies and schema version are required");
  return async () => {
    if (lifecycle.status() !== "ready") return { ready: false, reason: lifecycle.status() };
    let timer;
    try {
      const timeout = Symbol("readiness_timeout");
      const result = await Promise.race([
        Promise.all([
          pool.query("SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1"),
          redis.ping(),
        ]),
        new Promise((resolve) => { timer = setTimeout(() => resolve(timeout), timeoutMs); }),
      ]);
      if (result === timeout) return { ready: false, reason: "dependency_timeout" };
      const [schemaResult, redisResult] = result;
      const rows = schemaResult[0] || [];
      if (rows[0]?.version !== expectedSchemaVersion) return { ready: false, reason: "schema_not_ready" };
      if (redisResult !== "PONG") return { ready: false, reason: "dependency_unavailable" };
      return { ready: true, reason: null };
    } catch {
      return { ready: false, reason: "dependency_unavailable" };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

const runtimeLifecycle = new RuntimeLifecycle();
module.exports = { RuntimeLifecycle, createReadinessCheck, runtimeLifecycle };
