import { Router } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission, requireSuperAdmin } from "../middleware/requireRole.middleware.js";
import * as directoryController from "../controllers/directory.controller.js";

const router = Router();
const premiumListingLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 3 });
const premiumUpgradeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5 });
const enquiryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 22, fields: 40, parts: 64 },
  fileFilter: (_req, file, callback) => {
    if (!allowedImageTypes.has(file.mimetype)) {
      return callback(Object.assign(new Error("Directory images must be JPG, PNG, or WebP"), { status: 415 }));
    }
    callback(null, true);
  },
}).any();
const walletQrUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single("file");

function handlePremiumUpload(req, res, next) {
  upload(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (error.code === "LIMIT_FILE_COUNT") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}

function handleWalletQrUpload(req, res, next) {
  walletQrUpload(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}

router.get("/premium/options", directoryController.premiumOptions);
router.get("/premium/payment-qr", authRequired, requireSuperAdmin, directoryController.listPremiumWalletQrCodes);
router.put(
  "/premium/payment-qr/:paymentMethod",
  authRequired,
  requireSuperAdmin,
  handleWalletQrUpload,
  directoryController.uploadPremiumWalletQrCode,
);
router.delete(
  "/premium/payment-qr/:paymentMethod",
  authRequired,
  requireSuperAdmin,
  directoryController.deletePremiumWalletQrCode,
);
router.post("/premium", premiumListingLimiter, handlePremiumUpload, directoryController.submitPremiumListing);
router.post("/premium/upgrade", premiumUpgradeLimiter, directoryController.upgradeListingToPremium);
router.post("/:id/enquiries", enquiryLimiter, directoryController.createEnquiry);
router.get("/:id/analytics", authRequired, requirePermission("leads.manage"), directoryController.listingAnalytics);

export default router;
