const { runHttpLoad, assertLoadGate } = require("../src/quality/loadGate");

function numberEnv(name, fallback, { min, max }) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${name} must be between ${min} and ${max}`);
  return value;
}

async function main() {
  const url = process.env.M7_LOAD_URL || "http://127.0.0.1:5000/live";
  const requests = numberEnv("M7_LOAD_REQUESTS", 200, { min: 1, max: 100000 });
  const concurrency = numberEnv("M7_LOAD_CONCURRENCY", 20, { min: 1, max: 500 });
  const timeoutMs = numberEnv("M7_LOAD_TIMEOUT_MS", 5000, { min: 100, max: 60000 });
  const thresholds = {
    maxP95Ms: numberEnv("M7_LOAD_MAX_P95_MS", 200, { min: 1, max: 60000 }),
    maxErrorRate: numberEnv("M7_LOAD_MAX_ERROR_RATE", 0.01, { min: 0, max: 1 }),
    minRequestsPerSecond: numberEnv("M7_LOAD_MIN_RPS", 10, { min: 0, max: 100000 }),
  };
  const headers = process.env.M7_LOAD_AUTH_TOKEN ? { authorization: `Bearer ${process.env.M7_LOAD_AUTH_TOKEN}` } : {};
  const report = await runHttpLoad({ url, requests, concurrency, timeoutMs, headers });
  assertLoadGate(report, thresholds);
  process.stdout.write(`${JSON.stringify({ status: "PASS", scenario: "engineering-http-smoke", url: new URL(url).origin, thresholds, report }, null, 2)}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { numberEnv, main };
