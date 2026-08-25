const DEFAULT_BUCKETS = [0.05, 0.1, 0.25, 0.3, 0.5, 1, 2, 5];

function escapeLabel(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}

function normalizeRoute(route) {
  const source = String(route || "unmatched").split("?")[0].slice(0, 160);
  return source
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, ":id")
    .replace(/\b0x[0-9a-f]{32,}\b/gi, ":id")
    .replace(/\/[0-9]{2,}(?=\/|$)/g, "/:id");
}

class HttpMetricsRegistry {
  constructor({ buckets = DEFAULT_BUCKETS } = {}) {
    this.buckets = [...buckets].sort((a, b) => a - b);
    this.active = 0;
    this.eventLoopLag = 0;
    this.series = new Map();
  }

  startRequest() { this.active += 1; }
  finishRequest() { this.active = Math.max(0, this.active - 1); }
  setEventLoopLag(seconds) { this.eventLoopLag = Math.max(0, Number(seconds) || 0); }

  observeRequest({ method, route, statusCode, durationSeconds }) {
    const normalizedMethod = String(method || "UNKNOWN").toUpperCase().slice(0, 12);
    const normalizedRoute = normalizeRoute(route);
    const status = String(Number(statusCode) || 0);
    const duration = Math.max(0, Number(durationSeconds) || 0);
    const key = `${normalizedMethod}\u0000${normalizedRoute}`;
    let series = this.series.get(key);
    if (!series) {
      series = { method: normalizedMethod, route: normalizedRoute, count: 0, sum: 0, statuses: new Map(), buckets: this.buckets.map(() => 0) };
      this.series.set(key, series);
    }
    series.count += 1;
    series.sum += duration;
    series.statuses.set(status, (series.statuses.get(status) || 0) + 1);
    this.buckets.forEach((bucket, index) => { if (duration <= bucket) series.buckets[index] += 1; });
  }

  toPrometheus() {
    const lines = [
      "# HELP vietticket_http_requests_total Completed HTTP requests",
      "# TYPE vietticket_http_requests_total counter",
      "# HELP vietticket_http_request_duration_seconds HTTP request duration",
      "# TYPE vietticket_http_request_duration_seconds histogram",
    ];
    for (const series of this.series.values()) {
      const base = `method="${escapeLabel(series.method)}",route="${escapeLabel(series.route)}"`;
      for (const [status, count] of series.statuses) lines.push(`vietticket_http_requests_total{${base},status="${status}"} ${count}`);
      this.buckets.forEach((bucket, index) => lines.push(`vietticket_http_request_duration_seconds_bucket{${base},le="${bucket}"} ${series.buckets[index]}`));
      lines.push(`vietticket_http_request_duration_seconds_bucket{${base},le="+Inf"} ${series.count}`);
      lines.push(`vietticket_http_request_duration_seconds_sum{${base}} ${series.sum}`);
      lines.push(`vietticket_http_request_duration_seconds_count{${base}} ${series.count}`);
    }
    lines.push("# HELP vietticket_http_requests_active HTTP requests currently executing");
    lines.push("# TYPE vietticket_http_requests_active gauge");
    lines.push(`vietticket_http_requests_active ${this.active}`);
    lines.push("# HELP vietticket_event_loop_lag_seconds Observed Node.js event-loop lag");
    lines.push("# TYPE vietticket_event_loop_lag_seconds gauge");
    lines.push(`vietticket_event_loop_lag_seconds ${this.eventLoopLag}`);
    return `${lines.join("\n")}\n`;
  }
}

module.exports = { HttpMetricsRegistry, normalizeRoute, escapeLabel, DEFAULT_BUCKETS };
