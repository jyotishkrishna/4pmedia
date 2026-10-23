import { Router } from "express";
import { authRequired } from "../middleware/auth.middleware.js";
import * as notificationsController from "../controllers/notifications.controller.js";

const router = Router();

router.get("/", authRequired, notificationsController.list);
router.post("/read", authRequired, notificationsController.markRead);
router.post("/read-all", authRequired, notificationsController.markAllRead);

export default router;
