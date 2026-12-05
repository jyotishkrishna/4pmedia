import { Router } from "express";
import { authRequired } from "../middleware/auth.middleware.js";
import { requireContentPermission } from "../middleware/contentPermission.middleware.js";
import { requireSuperAdmin } from "../middleware/requireRole.middleware.js";
import * as contentController from "../controllers/content.controller.js";

const router = Router();

router.get("/:type", authRequired, requireContentPermission(), contentController.list);
router.post("/:type", authRequired, requireContentPermission(), contentController.create);
router.get("/:type/:id", authRequired, requireContentPermission(), contentController.get);
router.patch("/news/bulk-status", authRequired, requireSuperAdmin, contentController.updateBulkNewsStatus);
router.put("/:type/:id", authRequired, requireContentPermission(), contentController.update);
router.patch("/:type/:id", authRequired, requireContentPermission(), contentController.update);
router.delete("/news/bulk", authRequired, requireSuperAdmin, contentController.removeBulkNews);
router.delete("/:type/:id", authRequired, requireContentPermission(), contentController.remove);

export default router;
