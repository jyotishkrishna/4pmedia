// backend/src/routes/users.routes.js
// Staff accounts and role assignments are restricted to users.manage.
import { Router } from "express";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/requireRole.middleware.js";
import * as usersController from "../controllers/users.controller.js";

const router = Router();

router.get("/", authRequired, requirePermission("users.manage"), usersController.listUsers);
router.post("/invite-staff", authRequired, requirePermission("users.manage"), usersController.inviteStaff);
router.get("/staff", authRequired, requirePermission("users.manage"), usersController.listStaff);
router.get("/roles", authRequired, requirePermission("users.manage"), usersController.listRoles);
router.patch("/:userId/status", authRequired, requirePermission("users.manage"), usersController.setAccountStatus);
router.patch("/:userId/business-type", authRequired, requirePermission("users.manage"), usersController.setBusinessType);
router.patch("/:userId/password", authRequired, requirePermission("users.manage"), usersController.resetPassword);
router.get("/:userId/roles", authRequired, requirePermission("users.manage"), usersController.getUserRoles);
router.post("/:userId/roles", authRequired, requirePermission("users.manage"), usersController.assignRole);
router.delete("/:userId/roles/:roleKey", authRequired, requirePermission("users.manage"), usersController.removeRole);

export default router;
