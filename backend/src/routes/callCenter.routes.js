import { Router } from "express";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission, requireSuperAdmin } from "../middleware/requireRole.middleware.js";
import * as callCenterController from "../controllers/callCenter.controller.js";

const router = Router();
router.use(authRequired, requireSuperAdmin, requirePermission("call_center.manage"));

router.get("/staff", callCenterController.listStaff);
router.post("/leads", callCenterController.createLead);
router.get("/leads", callCenterController.listLeads);
router.get("/leads/:type/:id/calls", callCenterController.listCalls);
router.post("/leads/:type/:id/calls", callCenterController.createCall);

export default router;
