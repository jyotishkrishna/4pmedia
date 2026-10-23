import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/requireRole.middleware.js";
import * as analyticsController from "../controllers/analytics.controller.js";

const router = Router();
const eventLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 600 });
const profileLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });
router.post("/events", eventLimiter, analyticsController.createEvent);
router.post("/profiles", profileLimiter, analyticsController.createVisitorProfile);
router.get("/profiles", authRequired, requirePermission("leads.manage"), analyticsController.listVisitorProfiles);
router.get("/summary", authRequired, requirePermission("analytics.view"), analyticsController.summary);
router.get("/reports.csv", authRequired, requirePermission("analytics.view"), analyticsController.exportReport);

export default router;
