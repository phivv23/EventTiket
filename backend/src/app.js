const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const { errorHandler } = require("./middlewares/error.middleware");

// Routes
const authRoutes = require("./routes/auth.routes");
const eventRoutes = require("./routes/events.routes");
const ticketRoutes = require("./routes/tickets.routes");
const marketplaceRoutes = require("./routes/marketplace.routes");
const checkinRoutes = require("./routes/checkin.routes");
const organizerRoutes = require("./routes/organizer.routes");
const paymentRoutes = require("./routes/payment.routes");
const waitingRoomRoutes = require("./routes/waitingRoom.routes");

const app = express();

// Security Middlewares
app.use(helmet());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan("dev"));

// Rate limiting (Anti-bot Layer 4)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: { success: false, message: "Too many requests, please try again later." },
});
app.use("/api/", limiter);

// Health & Metrics check
app.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.get("/metrics", (req, res) => {
  const memoryUsage = process.memoryUsage();
  res.json({
    uptime: process.uptime(),
    timestamp: Date.now(),
    memory: {
      rss: `${Math.round(memoryUsage.rss / 1024 / 1024)} MB`,
      heapTotal: `${Math.round(memoryUsage.heapTotal / 1024 / 1024)} MB`,
      heapUsed: `${Math.round(memoryUsage.heapUsed / 1024 / 1024)} MB`,
    },
    nodeVersion: process.version,
    arch: process.arch,
  });
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api/marketplace", marketplaceRoutes);
app.use("/api/checkins", checkinRoutes);
app.use("/api/organizer", organizerRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/waiting-room", waitingRoomRoutes);

// Error Handler
app.use(errorHandler);

module.exports = app;
