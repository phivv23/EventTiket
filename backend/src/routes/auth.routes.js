const express = require("express");
const router = express.Router();
const authController = require("../controllers/auth.controller");
const { authenticate, authorize } = require("../middlewares/auth.middleware");
const validate = require("../middlewares/validate");
const {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  emailTokenSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateRoleSchema,
} = require("../validators/schemas");

router.post("/register", validate({ body: registerSchema }), authController.register);
router.post("/login", validate({ body: loginSchema }), authController.login);
router.post("/refresh", validate({ body: refreshTokenSchema }), authController.refreshToken);
router.post("/verify-email", validate({ body: emailTokenSchema }), authController.verifyEmail);
router.post("/resend-verification", validate({ body: forgotPasswordSchema }), authController.resendVerification);
router.post("/forgot-password", validate({ body: forgotPasswordSchema }), authController.forgotPassword);
router.post("/reset-password", validate({ body: resetPasswordSchema }), authController.resetPassword);
router.post("/logout", validate({ body: refreshTokenSchema }), authController.logout);
router.post("/revoke-all-sessions", authenticate, authController.revokeAllSessions);
router.get("/me", authenticate, authController.getMe);
router.get("/household", authenticate, authController.getHousehold);
router.get("/users", authenticate, authorize("ADMIN"), authController.getAllUsers);
router.patch("/users/:userId/role", authenticate, authorize("ADMIN"), validate({ body: updateRoleSchema }), authController.updateUserRole);

module.exports = router;
