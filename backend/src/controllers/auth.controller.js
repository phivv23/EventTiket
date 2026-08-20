const authService = require("../services/auth.service");
const accountSecurityService = require("../services/accountSecurity.service");

class AuthController {
  async register(req, res, next) {
    try {
      const { email, password, fullName, phone } = req.body;
      if (!email || !password || !fullName) {
        return res.status(400).json({ success: false, message: "Missing required fields" });
      }
      const data = await authService.register({ email, password, fullName, phone });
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

  async refreshToken(req, res, next) {
    try {
      const { refreshToken } = req.body;
      if (!refreshToken) {
        return res.status(400).json({ success: false, message: "Refresh token is required" });
      }
      const data = await authService.refreshAccessToken(refreshToken);
      res.json({ success: true, data });
    } catch (err) {
      res.status(401).json({ success: false, message: err.message });
    }
  }

  async logout(req, res, next) {
    try {
      await authService.logout(req.body.refreshToken);
      res.status(204).end();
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

  async verifyEmail(req, res, next) {
    try {
      const data = await accountSecurityService.verifyEmail(req.body.token);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async resendVerification(req, res, next) {
    try {
      await accountSecurityService.requestEmailVerification(req.body.email);
      res.json({ success: true, data: { accepted: true } });
    } catch (err) {
      next(err);
    }
  }

  async forgotPassword(req, res, next) {
    try {
      await accountSecurityService.requestPasswordReset(req.body.email);
      res.json({ success: true, data: { accepted: true } });
    } catch (err) {
      next(err);
    }
  }

  async resetPassword(req, res, next) {
    try {
      const data = await accountSecurityService.resetPassword(req.body.token, req.body.password);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async revokeAllSessions(req, res, next) {
    try {
      const data = await accountSecurityService.revokeAllSessions(req.user.userId, {
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async updateUserRole(req, res, next) {
    try {
      const data = await accountSecurityService.updateUserRole({
        actorUserId: req.user.userId,
        targetUserId: req.params.userId,
        role: req.body.role,
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new AuthController();
