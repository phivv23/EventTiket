const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("M7 load report calculates stable p95, error ratio and throughput", () => {
  const { summarizeLoad } = require("../src/quality/loadGate");
  const samples = Array.from({ length: 100 }, (_, index) => ({ durationMs: index + 1, statusCode: index < 98 ? 200 : 503 }));
  const report = summarizeLoad(samples, 2000);
  assert.equal(report.requests, 100);
  assert.equal(report.errors, 2);
  assert.equal(report.errorRate, 0.02);
  assert.equal(report.p50Ms, 50);
  assert.equal(report.p95Ms, 95);
  assert.equal(report.p99Ms, 99);
  assert.equal(report.requestsPerSecond, 50);
});

test("M7 capacity thresholds fail closed with explicit violated gates", () => {
  const { assertLoadGate } = require("../src/quality/loadGate");
  const good = { requests: 200, errors: 0, errorRate: 0, p95Ms: 80, requestsPerSecond: 50 };
  assert.equal(assertLoadGate(good, { maxP95Ms: 200, maxErrorRate: 0.01, minRequestsPerSecond: 20 }), true);
  assert.throws(
    () => assertLoadGate({ ...good, p95Ms: 250, errorRate: 0.02, requestsPerSecond: 5 }, { maxP95Ms: 200, maxErrorRate: 0.01, minRequestsPerSecond: 20 }),
    (error) => /p95/.test(error.message) && /error rate/.test(error.message) && /throughput/.test(error.message)
  );
});

test("M7 HTTP load runner bounds concurrency and records every response", async () => {
  const { runHttpLoad } = require("../src/quality/loadGate");
  let active = 0;
  let peak = 0;
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    return { status: calls === 17 ? 503 : 200 };
  };
  const report = await runHttpLoad({ url: "http://127.0.0.1/live", requests: 40, concurrency: 4, fetchImpl });
  assert.equal(calls, 40);
  assert.equal(report.requests, 40);
  assert.equal(report.errors, 1);
  assert.ok(peak <= 4);
});

test("M7 capacity CLI exposes bounded environment configuration", () => {
  const cli = fs.readFileSync(path.join(__dirname, "..", "scripts", "m7-load.js"), "utf8");
  assert.match(cli, /M7_LOAD_URL/);
  assert.match(cli, /M7_LOAD_REQUESTS/);
  assert.match(cli, /M7_LOAD_CONCURRENCY/);
  assert.match(cli, /M7_LOAD_MAX_P95_MS/);
  assert.match(cli, /assertLoadGate/);
  assert.doesNotMatch(cli, /eval\(|child_process|shell:\s*true/);
});
