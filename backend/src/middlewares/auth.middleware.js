const jwt = require("jsonwebtoken");
const pool = require("../config/database");
require("dotenv").config();

const JWT_SECRET = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
const JWT_ISSUER = process.env.JWT_ISSUER || "vietticket-auth";
const JWT_AUDIENCE = process.env.JWT_AUDIENCE || "vietticket-api";

async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Authentication required" });
  }

  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"], issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
    if (decoded.type !== "access" || !decoded.userId) throw new Error("Invalid access token payload");
    const [users] = await pool.query("SELECT status, role FROM users WHERE id = ? LIMIT 1", [decoded.userId]);
    if (!users.length || users[0].status !== "ACTIVE") {
      return res.status(401).json({ success: false, message: "Account is inactive or unavailable" });
    }
    req.user = { ...decoded, role: users[0].role };
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Invalid or expired token" });
  }
}

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Forbidden: Access denied" });
    }
    next();
  };
}

module.exports = {
  authenticate,
  authorize,
};
