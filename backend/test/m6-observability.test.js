const test = require("node:test");
const assert = require("node:assert/strict");

test("M6 validates correlation IDs and propagates W3C trace context", () => {
  const { buildRequestContext } = require("../src/observability/requestContext");
  const valid = buildRequestContext({
    requestId: "checkout-01_A",
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
  });
  assert.equal(valid.requestId, "checkout-01_A");
  assert.equal(valid.traceId, "4bf92f3577b34da6a3ce929d0e0e4736");
  assert.match(valid.traceparent, /^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);

  const generated = buildRequestContext({ requestId: "bad request id\nforge", traceparent: "invalid" });
  assert.match(generated.requestId, /^[0-9a-f-]{36}$/);
  assert.match(generated.traceId, /^[0-9a-f]{32}$/);
  assert.match(generated.traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
});

test("M6 redacts nested credentials, tokens and attendee identity from structured logs", () => {
  const { redactSensitive } = require("../src/observability/redaction");
  const input = {
    requestId: "safe-id",
    authorization: "Bearer secret",
    body: {
      password: "secret-password",
      attendeeIdCard: "012345678901",
      payment: { apiKey: "payos-secret", amount: 100000 },
    },
    nested: [{ refreshToken: "refresh-secret", keyVersion: "v2" }],
  };
  const redacted = redactSensitive(input);
  assert.equal(redacted.requestId, "safe-id");
  assert.equal(redacted.authorization, "[REDACTED]");
  assert.equal(redacted.body.password, "[REDACTED]");
  assert.equal(redacted.body.attendeeIdCard, "[REDACTED]");
  assert.equal(redacted.body.payment.apiKey, "[REDACTED]");
  assert.equal(redacted.body.payment.amount, 100000);
  assert.equal(redacted.nested[0].refreshToken, "[REDACTED]");
  assert.equal(redacted.nested[0].keyVersion, "v2");
  assert.equal(input.body.password, "secret-password");
});

test("M6 Prometheus registry records bounded HTTP latency and saturation metrics", () => {
  const { HttpMetricsRegistry } = require("../src/observability/httpMetrics");
  const registry = new HttpMetricsRegistry({ buckets: [0.1, 0.5, 1] });
  registry.startRequest();
  registry.observeRequest({ method: "POST", route: "/api/tickets/:id", statusCode: 201, durationSeconds: 0.3 });
  registry.finishRequest();
  registry.setEventLoopLag(0.012);
  const output = registry.toPrometheus();

  assert.match(output, /vietticket_http_requests_total\{method="POST",route="\/api\/tickets\/:id",status="201"\} 1/);
  assert.match(output, /vietticket_http_request_duration_seconds_bucket\{method="POST",route="\/api\/tickets\/:id",le="0\.5"\} 1/);
  assert.match(output, /vietticket_http_request_duration_seconds_count\{method="POST",route="\/api\/tickets\/:id"\} 1/);
  assert.match(output, /vietticket_http_requests_active 0/);
  assert.match(output, /vietticket_event_loop_lag_seconds 0\.012/);
  assert.doesNotMatch(output, /ticket-secret-id/);
});

test("M6 request middleware emits trace headers and one redacted structured access log", () => {
  const { EventEmitter } = require("node:events");
  const { HttpMetricsRegistry } = require("../src/observability/httpMetrics");
  const { createRequestObservability } = require("../src/observability/httpMiddleware");
  const { getRequestContext } = require("../src/observability/requestContext");
  const registry = new HttpMetricsRegistry({ buckets: [0.5] });
  const entries = [];
  const logger = { info(message, meta) { entries.push({ message, meta }); } };
  const middleware = createRequestObservability({ registry, logger, now: (() => { let value = 1000; return () => (value += 250); })() });
  const req = {
    method: "POST", originalUrl: "/api/tickets/private-ticket-id?token=secret", baseUrl: "/api",
    route: undefined, ip: "127.0.0.1", get(name) {
      return { "x-request-id": "purchase-42", traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01" }[name.toLowerCase()];
    },
  };
  const res = new EventEmitter();
  res.statusCode = 201;
  res.headers = {};
  res.setHeader = (name, value) => { res.headers[name.toLowerCase()] = value; };
  let contextDuringRequest;
  middleware(req, res, () => { contextDuringRequest = getRequestContext(); });
  req.route = { path: "/tickets/:id" };
  res.emit("finish");

  assert.equal(res.headers["x-request-id"], "purchase-42");
  assert.match(res.headers.traceparent, /^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);
  assert.equal(contextDuringRequest.requestId, "purchase-42");
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].meta.route, "/api/tickets/:id");
  assert.equal(entries[0].meta.requestId, "purchase-42");
  assert.doesNotMatch(JSON.stringify(entries), /private-ticket-id|token=secret|127\.0\.0\.1/);
  assert.match(registry.toPrometheus(), /route="\/api\/tickets\/:id"/);
});

test("M6 logger formatter adds request context and redacts secrets", () => {
  const { runWithRequestContext } = require("../src/observability/requestContext");
  const { formatLogInfo } = require("../src/utils/logger");
  const formatted = runWithRequestContext(
    { requestId: "request-7", traceId: "a".repeat(32), spanId: "b".repeat(16) },
    () => formatLogInfo({ level: "error", message: "provider failed", apiKey: "do-not-log", amount: 1 })
  );
  assert.equal(formatted.requestId, "request-7");
  assert.equal(formatted.traceId, "a".repeat(32));
  assert.equal(formatted.apiKey, "[REDACTED]");
  assert.equal(formatted.amount, 1);
});

test("M6 application wires structured request telemetry and commercial saturation gauges", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const app = fs.readFileSync(path.resolve(__dirname, "../src/app.js"), "utf8");
  assert.match(app, /createRequestObservability/);
  assert.match(app, /httpMetrics\.toPrometheus\(\)/);
  assert.doesNotMatch(app, /require\("morgan"\)/);
  for (const metric of [
    "vietticket_outbox_oldest_seconds",
    "vietticket_outbox_dead_letter_total",
    "vietticket_blockchain_queue_waiting",
    "vietticket_payment_mismatches_open",
    "vietticket_relayer_balance_wei",
    "vietticket_blockchain_circuit_open",
  ]) assert.match(app, new RegExp(metric));
});
