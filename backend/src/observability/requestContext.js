const crypto = require("node:crypto");
const { AsyncLocalStorage } = require("node:async_hooks");

const storage = new AsyncLocalStorage();
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;
const TRACEPARENT_PATTERN = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i;

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString("hex");
}

function validTracePart(value) {
  return value && !/^0+$/.test(value);
}

function buildRequestContext({ requestId, traceparent } = {}) {
  const normalizedRequestId = REQUEST_ID_PATTERN.test(String(requestId || ""))
    ? String(requestId)
    : crypto.randomUUID();
  const match = TRACEPARENT_PATTERN.exec(String(traceparent || ""));
  const incomingValid = match && validTracePart(match[1]) && validTracePart(match[2]);
  const traceId = incomingValid ? match[1].toLowerCase() : randomHex(16);
  const traceFlags = incomingValid ? match[3].toLowerCase() : "01";
  const spanId = randomHex(8);
  return {
    requestId: normalizedRequestId,
    traceId,
    spanId,
    traceFlags,
    traceparent: `00-${traceId}-${spanId}-${traceFlags}`,
  };
}

function runWithRequestContext(context, callback) {
  return storage.run(context, callback);
}

function getRequestContext() {
  return storage.getStore() || {};
}

module.exports = { buildRequestContext, runWithRequestContext, getRequestContext, REQUEST_ID_PATTERN, TRACEPARENT_PATTERN };
