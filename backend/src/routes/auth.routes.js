const express = require("express");
const router = express.Router();
const authController = require("../controllers/auth.controller");
const { authenticate, authorize } = require("../middlewares/auth.middleware");
const validate = require("../middlewares/validate");
const { registerSchema, loginSchema, refreshTokenSchema } = require("../validators/schemas");

router.post("/register", validate({ body: registerSchema }), authController.register);
router.post("/login", validate({ body: loginSchema }), authController.login);
router.post("/refresh", validate({ body: refreshTokenSchema }), authController.refreshToken);
router.post("/logout", authenticate, validate({ body: refreshTokenSchema }), authController.logout);
router.get("/me", authenticate, authController.getMe);
router.get("/household", authenticate, authController.getHousehold);
router.get("/users", authenticate, authorize("ADMIN"), authController.getAllUsers);

module.exports = router;
