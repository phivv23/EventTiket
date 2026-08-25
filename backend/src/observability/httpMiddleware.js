const crypto = require("node:crypto");
const { buildRequestContext, runWithRequestContext } = require("./requestContext");
const { normalizeRoute } = require("./httpMetrics");

function hashClientAddress(value) {
  if (!value) return undefined;
  const salt = process.env.LOG_IP_HASH_SALT || "development-log-salt";
  return crypto.createHash("sha256").update(`${salt}:${value}`).digest("hex").slice(0, 24);
}

function resolvedRoute(req) {
  if (!req.route?.path) return "unmatched";
  return normalizeRoute(`${req.baseUrl || ""}${req.route.path}`);
}

function createRequestObservability({ registry, logger, now = Date.now }) {
  if (!registry || !logger) throw new Error("Request observability requires a metrics registry and logger");
  return (req, res, next) => {
    const context = buildRequestContext({ requestId: req.get("x-request-id"), traceparent: req.get("traceparent") });
    req.requestId = context.requestId;
    req.traceId = context.traceId;
    res.setHeader("x-request-id", context.requestId);
    res.setHeader("traceparent", context.traceparent);
    const startedAt = now();
    registry.startRequest();
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      const durationSeconds = Math.max(0, now() - startedAt) / 1000;
      const route = resolvedRoute(req);
      registry.observeRequest({ method: req.method, route, statusCode: res.statusCode, durationSeconds });
      registry.finishRequest();
      runWithRequestContext(context, () => logger.info("http_request", {
        requestId: context.requestId,
        traceId: context.traceId,
        method: req.method,
        route,
        statusCode: res.statusCode,
        durationMs: Math.round(durationSeconds * 1000),
        clientHash: hashClientAddress(req.ip),
      }));
    };
    res.once("finish", finish);
    res.once("close", finish);
    return runWithRequestContext(context, next);
  };
}

module.exports = { createRequestObservability, hashClientAddress, resolvedRoute };
