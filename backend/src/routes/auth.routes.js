// backend/src/routes/auth.routes.js
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth.middleware.js";
import { validate, registerSchema, loginSchema, changePasswordSchema } from "../validators/auth.validators.js";
import * as authController from "../controllers/auth.controller.js";
import { requireSuperAdmin } from "../middleware/requireRole.middleware.js";

const router = Router();

// Loose brute-force guard on the two credential-checking endpoints.
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });
const passwordChangeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5 });

router.post("/register", authLimiter, validate(registerSchema), authController.register);
router.post("/login", authLimiter, validate(loginSchema), authController.login);
router.post("/refresh", authController.refresh);
router.post("/logout", authController.logout);
router.get("/me", authRequired, authController.me);
router.patch(
  "/change-password",
  passwordChangeLimiter,
  authRequired,
  requireSuperAdmin,
  validate(changePasswordSchema),
  authController.changePassword,
);

export default router;
