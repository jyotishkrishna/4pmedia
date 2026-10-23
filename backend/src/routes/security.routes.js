import { Router } from "express";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/requireRole.middleware.js";
import * as securityController from "../controllers/security.controller.js";

const router = Router();
const staff = authRequired;
const canManageSecurity = requirePermission("security.manage");

router.get("/activity", staff, canManageSecurity, securityController.listActivity);
router.get("/login-history", staff, canManageSecurity, securityController.listLoginHistory);
router.get("/sessions", staff, canManageSecurity, securityController.listSessions);
router.post("/sessions/revoke", staff, canManageSecurity, securityController.revokeSession);
router.post("/sessions/revoke-all/:userId", staff, canManageSecurity, securityController.revokeAllSessions);
router.get("/backups", staff, canManageSecurity, securityController.listBackups);
router.post("/backups", staff, canManageSecurity, securityController.createBackup);
router.get("/backups/:file", staff, canManageSecurity, securityController.downloadBackup);
router.delete("/backups/:file", staff, canManageSecurity, securityController.deleteBackup);
router.post("/backups/restore", staff, canManageSecurity, securityController.restoreBackup);
router.get("/settings", staff, canManageSecurity, securityController.securitySettings);

export default router;
