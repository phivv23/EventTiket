const mysql = require("mysql2/promise");
require("dotenv").config();

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: parseInt(process.env.DB_PORT || "3306", 10),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "rootpassword",
  database: process.env.DB_NAME || "vietticket_db",
  waitForConnections: true,
  connectionLimit: 20,
  queueLimit: 0,
  timezone: "+07:00",
});

module.exports = pool;
