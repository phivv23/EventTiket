const Redis = require("ioredis");
require("dotenv").config();

const redisConfig = {
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379", 10),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
};

const redisClient = new Redis(redisConfig);

redisClient.on("connect", () => {
  console.log(" Connected to Redis successfully");
});

redisClient.on("error", (err) => {
  console.error(" Redis Connection Error:", err.message);
});

redisClient.redisConfig = redisConfig;
redisClient.redisClient = redisClient;

module.exports = redisClient;

