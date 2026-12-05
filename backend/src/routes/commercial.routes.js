import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission, requireAnyPermission } from "../middleware/requireRole.middleware.js";
import * as commercialController from "../controllers/commercial.controller.js";

const router = Router();
const bannerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single("file");
const staff = authRequired;
const canViewPayments = requirePermission("payments.view");
const canManagePayments = requirePermission("payments.manage");
const canViewPremium = requirePermission("premium.view");
const canManagePremium = requirePermission("premium.manage");
const canManageAds = requirePermission("ads.manage");
const canViewAds = requireAnyPermission(["ads.manage", "ads.view"]);

function handleBannerUpload(req, res, next) {
  bannerUpload(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}

router.get("/callback/esewa", commercialController.esewaCallback);
router.get("/callback/khalti", commercialController.khaltiCallback);
// Checkout sends gateways back to ${PUBLIC_API_BASE_URL}/payments/callback/…;
// before these aliases that URL had no route and returning customers got a 404.
router.get("/payments/callback/esewa", commercialController.esewaCallback);
router.get("/payments/callback/khalti", commercialController.khaltiCallback);

// Public payment-result lookups (no personal data). Mounted at the API root, so
// this is /api/v1/payments/status/:ref; /commercial/... is an alias.
const paymentStatusLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
router.get("/payments/status/:ref", paymentStatusLimiter, commercialController.paymentStatus);
router.get("/commercial/payments/status/:ref", paymentStatusLimiter, commercialController.paymentStatus);

router.get("/payments", staff, canViewPayments, commercialController.listPayments);
router.post("/payments", staff, canManagePayments, commercialController.createPayment);
router.patch("/payments/:id", staff, canManagePayments, commercialController.updatePayment);
router.post("/payments/:id/refunds", staff, canManagePayments, commercialController.refundPayment);
router.post("/payments/:id/checkout", staff, canManagePayments, commercialController.startCheckout);

router.get("/premium", staff, canViewPremium, commercialController.listSubscriptions);
router.get("/premium/notifications", staff, canViewPremium, commercialController.listPremiumExpiryNotifications);
router.post("/premium", staff, canManagePremium, commercialController.createSubscription);
router.patch("/premium/:id", staff, canManagePremium, commercialController.updateSubscription);
router.post("/premium/:id/renewals", staff, canManagePremium, commercialController.renewSubscription);

router.get("/gateways", staff, canViewPayments, commercialController.listGatewaySettings);
router.put("/gateways/:provider", staff, canManagePayments, commercialController.updateGatewaySetting);

router.get("/ads", staff, canViewAds, commercialController.listAds);
router.post("/ads", staff, canManageAds, commercialController.createAd);
router.patch("/ads/:id", staff, canManageAds, commercialController.updateAd);
router.delete("/ads/:id", staff, canManageAds, commercialController.deleteAd);
router.post(
  "/ads/:id/banner",
  staff,
  canManageAds,
  handleBannerUpload,
  commercialController.bannerUploadMiddleware,
  commercialController.uploadAdBanner,
);

export default router;
