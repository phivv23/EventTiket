const winston = require("winston");
const path = require("node:path");
const fs = require("node:fs");
const { redactSensitive } = require("../observability/redaction");
const { getRequestContext } = require("../observability/requestContext");

function formatLogInfo(info) {
  const context = getRequestContext();
  return redactSensitive({
    ...info,
    requestId: info.requestId || context.requestId,
    traceId: info.traceId || context.traceId,
    spanId: info.spanId || context.spanId,
  });
}

const redactFormat = winston.format((info) => {
  Object.assign(info, formatLogInfo(info));
  return info;
});

const transports = [new winston.transports.Console()];
if (process.env.LOG_FILE_ENABLED === "true") {
  const logDir = path.resolve(__dirname, "../../logs");
  fs.mkdirSync(logDir, { recursive: true });
  transports.push(
    new winston.transports.File({ filename: path.join(logDir, "error.log"), level: "error", maxsize: 5242880, maxFiles: 5 }),
    new winston.transports.File({ filename: path.join(logDir, "combined.log"), maxsize: 10485760, maxFiles: 5 })
  );
}

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    redactFormat(),
    winston.format.json()
  ),
  defaultMeta: {
    service: process.env.SERVICE_NAME || "vietticket-backend",
    processRole: process.env.PROCESS_ROLE || "combined",
    env: process.env.APP_MODE || process.env.NODE_ENV || "development",
    release: process.env.RELEASE_ID || "development",
  },
  transports,
});

module.exports = logger;
module.exports.formatLogInfo = formatLogInfo;
