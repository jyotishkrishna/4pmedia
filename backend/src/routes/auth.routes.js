// backend/src/routes/auth.routes.js
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth.middleware.js";
import { validate, registerSchema, loginSchema } from "../validators/auth.validators.js";
import * as authController from "../controllers/auth.controller.js";

const router = Router();

// Loose brute-force guard on the two credential-checking endpoints.
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });

router.post("/register", authLimiter, validate(registerSchema), authController.register);
router.post("/login", authLimiter, validate(loginSchema), authController.login);
router.post("/refresh", authController.refresh);
router.post("/logout", authController.logout);
router.get("/me", authRequired, authController.me);

export default router;
