import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth.middleware.js";
import { requireAccountType, requirePermission, requireAnyPermission } from "../middleware/requireRole.middleware.js";
import { findById } from "../db/users.repo.js";
import * as adsController from "../controllers/ads.controller.js";

const router = Router();
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single("file");
const publicEventLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 1200 });
const campaignRequestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20 });
const businessUser = [
  authRequired,
  requireAccountType("business"),
  async (req, res, next) => {
    try {
      const user = await findById(req.user.id);
      if (!user || !user.is_active) return res.status(403).json({ error: "Business account is deactivated" });
      next();
    } catch (error) {
      next(error);
    }
  },
];
const adManager = [authRequired, requirePermission("ads.manage")];
// Read-only reporting screens are also open to roles holding ads.view (e.g. finance_admin).
const adViewer = [authRequired, requireAnyPermission(["ads.manage", "ads.view"])];
function receiveCreative(req, res, next) {
  imageUpload(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}
function requireCreative(req, res, next) {
  if (!req.file) return res.status(400).json({ error: "Choose a creative image to upload" });
  next();
}

router.get("/spaces", adsController.placements);
router.get("/payment-options", adsController.paymentOptions);
router.get("/serve", publicEventLimiter, adsController.serve);
router.get("/click/:id", publicEventLimiter, adsController.click);

router.get("/campaigns", ...businessUser, adsController.advertiserCampaigns);
router.get("/campaigns/report.csv", ...businessUser, adsController.advertiserReport);
router.post(
  "/campaigns",
  ...businessUser,
  campaignRequestLimiter,
  receiveCreative,
  adsController.advertiserBannerUploadMiddleware,
  adsController.createAdvertiserCampaign,
);
router.patch("/campaigns/:id", ...businessUser, adsController.updateAdvertiserCampaign);
router.post(
  "/campaigns/:id/banner",
  ...businessUser,
  receiveCreative,
  requireCreative,
  adsController.advertiserBannerUploadMiddleware,
  adsController.uploadAdvertiserBanner,
);
router.post("/campaigns/:id/checkout", ...businessUser, campaignRequestLimiter, adsController.checkoutAdvertiserCampaign);

router.get("/admin/spaces", ...adViewer, adsController.adminPlacements);
router.patch("/admin/spaces/:placement", ...adManager, adsController.updatePlacement);
router.get("/admin/advertisers", ...adViewer, adsController.adminAdvertisers);
router.patch("/admin/advertisers/:id", ...adManager, adsController.updateAdvertiserStatus);
router.get("/report.csv", ...adViewer, adsController.report);

export default router;
