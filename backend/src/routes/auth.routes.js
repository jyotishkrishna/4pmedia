// backend/src/routes/auth.routes.js
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth.middleware.js";
import {
  validate,
  registerSchema,
  loginSchema,
  changePasswordSchema,
  passwordResetRequestSchema,
  passwordResetSchema,
} from "../validators/auth.validators.js";
import * as authController from "../controllers/auth.controller.js";

const router = Router();

const limiterDefaults = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
};
// Brute-force guards on the credential-checking endpoints. Login and register
// have separate buckets so sign-ups from a shared IP cannot lock out sign-ins.
const loginLimiter = rateLimit({ ...limiterDefaults, max: 20 });
const registerLimiter = rateLimit({ ...limiterDefaults, max: 20 });
const passwordChangeLimiter = rateLimit({ ...limiterDefaults, max: 5 });
const passwordResetRequestLimiter = rateLimit({ ...limiterDefaults, max: 5 });
const passwordResetLimiter = rateLimit({ ...limiterDefaults, max: 10 });
// Refresh is called on page load and access-token expiry; keep it generous but bounded.
const refreshLimiter = rateLimit({ ...limiterDefaults, max: 300 });

router.post("/register", registerLimiter, validate(registerSchema), authController.register);
router.post("/login", loginLimiter, validate(loginSchema), authController.login);
router.post(
  "/forgot-password",
  passwordResetRequestLimiter,
  validate(passwordResetRequestSchema),
  authController.requestPasswordReset,
);
router.post(
  "/reset-password",
  passwordResetLimiter,
  validate(passwordResetSchema),
  authController.resetPassword,
);
router.post("/refresh", refreshLimiter, authController.refresh);
router.post("/logout", authController.logout);
router.get("/me", authRequired, authController.me);
// Any signed-in account may rotate its own password (the current password is
// re-verified). Previously limited to Super Admins, which left invited staff
// and users given an admin-set temporary password unable to replace it.
router.patch(
  "/change-password",
  passwordChangeLimiter,
  authRequired,
  validate(changePasswordSchema),
  authController.changePassword,
);

export default router;
