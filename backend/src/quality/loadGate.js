const { performance } = require("node:perf_hooks");

function percentile(sorted, ratio) {
  if (!sorted.length) return 0;
  const index = Math.max(0, Math.ceil(sorted.length * ratio) - 1);
  return Number(sorted[index].toFixed(3));
}

function summarizeLoad(samples, elapsedMs) {
  const durations = samples.map((sample) => Number(sample.durationMs) || 0).sort((a, b) => a - b);
  const errors = samples.filter((sample) => !Number(sample.statusCode) || Number(sample.statusCode) >= 400).length;
  const requests = samples.length;
  return {
    requests,
    errors,
    errorRate: requests ? Number((errors / requests).toFixed(6)) : 1,
    p50Ms: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    p99Ms: percentile(durations, 0.99),
    maxMs: durations.length ? Number(durations[durations.length - 1].toFixed(3)) : 0,
    elapsedMs: Number(Math.max(0, elapsedMs).toFixed(3)),
    requestsPerSecond: elapsedMs > 0 ? Number((requests * 1000 / elapsedMs).toFixed(3)) : 0,
  };
}

function assertLoadGate(report, { maxP95Ms, maxErrorRate, minRequestsPerSecond }) {
  const violations = [];
  if (report.p95Ms > maxP95Ms) violations.push(`p95 ${report.p95Ms}ms exceeds ${maxP95Ms}ms`);
  if (report.errorRate > maxErrorRate) violations.push(`error rate ${report.errorRate} exceeds ${maxErrorRate}`);
  if (report.requestsPerSecond < minRequestsPerSecond) violations.push(`throughput ${report.requestsPerSecond}rps is below ${minRequestsPerSecond}rps`);
  if (violations.length) throw new Error(`M7 load gate failed: ${violations.join("; ")}`);
  return true;
}

async function runHttpLoad({ url, requests, concurrency, fetchImpl = fetch, timeoutMs = 5000, headers = {} }) {
  const parsed = new URL(url);
  if (!new Set(["http:", "https:"]).has(parsed.protocol)) throw new Error("M7 load URL must use HTTP or HTTPS");
  const total = Math.max(1, Math.min(Number(requests) || 1, 100000));
  const width = Math.max(1, Math.min(Number(concurrency) || 1, 500, total));
  const samples = new Array(total);
  let nextIndex = 0;
  const started = performance.now();

  async function worker() {
    while (nextIndex < total) {
      const index = nextIndex;
      nextIndex += 1;
      const requestStarted = performance.now();
      try {
        const response = await fetchImpl(parsed, { method: "GET", headers, signal: AbortSignal.timeout(timeoutMs) });
        samples[index] = { durationMs: performance.now() - requestStarted, statusCode: response.status };
      } catch {
        samples[index] = { durationMs: performance.now() - requestStarted, statusCode: 0 };
      }
    }
  }

  await Promise.all(Array.from({ length: width }, () => worker()));
  return summarizeLoad(samples, performance.now() - started);
}

module.exports = { percentile, summarizeLoad, assertLoadGate, runHttpLoad };
