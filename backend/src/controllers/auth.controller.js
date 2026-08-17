const authService = require("../services/auth.service");

class AuthController {
  async register(req, res, next) {
    try {
      const { email, password, fullName, phone, role } = req.body;
      if (!email || !password || !fullName) {
        return res.status(400).json({ success: false, message: "Missing required fields" });
      }
      const data = await authService.register({ email, password, fullName, phone, role });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async login(req, res, next) {
    try {
      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ success: false, message: "Email and password required" });
      }
      const data = await authService.login({ email, password });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getMe(req, res, next) {
    try {
      const data = await authService.getProfile(req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getHousehold(req, res, next) {
    try {
      const data = await authService.getHouseholdInfo(req.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getAllUsers(req, res, next) {
    try {
      const data = await authService.getAllUsers();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new AuthController();
