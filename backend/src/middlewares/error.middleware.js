function errorHandler(err, req, res, next) {
  const logger = require("../utils/logger");
  logger.error("Unhandled request error", { requestId: req.requestId, error: err.message, stack: err.stack });

  const statusCode = err.statusCode || 500;
  const message = statusCode >= 500 && process.env.APP_MODE !== "development" ? "Internal Server Error" : (err.message || "Internal Server Error");

  res.status(statusCode).json({
    success: false,
    message,
    code: err.code,
    requestId: req.requestId,
    stack: process.env.APP_MODE === "development" ? err.stack : undefined,
  });
}

module.exports = {
  errorHandler,
};
