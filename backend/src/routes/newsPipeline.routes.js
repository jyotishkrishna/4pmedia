import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission, requireAnyPermission, requireSuperAdmin } from "../middleware/requireRole.middleware.js";
import * as controller from "../controllers/newsPipeline.controller.js";

const router = Router();

const sourceManager = [authRequired, requirePermission("sources.manage")];
const editorViewer = [authRequired, requireAnyPermission(["sources.manage", "news.review", "news.edit"])];
const draftEditor = [authRequired, requireAnyPermission(["news.edit", "sources.manage"])];
const reviewer = [authRequired, requirePermission("news.review")];
const categoryManager = [authRequired, requireSuperAdmin];

// Public webhook ingestion (token-authenticated, rate limited).
const webhookLimiter = rateLimit({ windowMs: 60 * 1000, max: 120 });

router.get("/status", ...editorViewer, controller.status);

router.get("/categories", ...categoryManager, controller.listNewsCategories);
router.post("/categories", ...categoryManager, controller.createNewsCategory);
router.patch("/categories/:id", ...categoryManager, controller.updateNewsCategory);

router.post("/collect", ...sourceManager, controller.collectAll);
router.get("/sources", ...sourceManager, controller.listSources);
router.post("/sources", ...sourceManager, controller.createSource);
router.patch("/sources/:id", ...sourceManager, controller.updateSource);
router.delete("/sources/:id", ...sourceManager, controller.deleteSource);
router.post("/sources/:id/token", ...sourceManager, controller.regenerateToken);
router.post("/sources/:id/collect", ...sourceManager, controller.collectSource);

router.get("/ingestions", ...editorViewer, controller.listIngestions);
router.get("/ingestions/:id", ...editorViewer, controller.getIngestion);
router.patch("/ingestions/:id", ...draftEditor, controller.updateIngestion);
router.post("/ingestions/:id/review", ...reviewer, controller.reviewIngestion);
router.post("/ingestions/:id/analyze", ...draftEditor, controller.reanalyzeIngestion);
router.post("/ingestions/:id/reject", ...draftEditor, controller.rejectIngestion);
router.post("/ingestions/:id/convert", ...draftEditor, controller.convertIngestion);

router.post("/drafts", ...draftEditor, controller.createManualDraft);
router.post("/webhook/:token", webhookLimiter, controller.webhook);

export default router;
