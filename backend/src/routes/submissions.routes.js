import { Router } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { authRequired } from "../middleware/auth.middleware.js";
import { requireSubmissionPermission } from "../middleware/submissionPermission.middleware.js";
import * as filesController from "../controllers/files.controller.js";
import * as submissionsController from "../controllers/submissions.controller.js";

const router = Router();
const publicSubmissionLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });
const allowedTipMimeTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const allowedCvMimeTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const newsTipUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 4 },
  fileFilter: (_req, file, callback) => {
    if (allowedTipMimeTypes.has(file.mimetype)) return callback(null, true);
    callback(Object.assign(new Error("Attachment must be a JPG, PNG, WebP image or PDF"), { status: 415 }));
  },
}).single("attachment");
const serviceEnquiryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 12 },
  fileFilter: (_req, file, callback) => {
    if (allowedTipMimeTypes.has(file.mimetype)) return callback(null, true);
    callback(Object.assign(new Error("Attachment must be a JPG, PNG, WebP image or PDF"), { status: 415 }));
  },
}).single("attachment");

function handleUpload(upload) {
  return (req, res, next) => {
    upload(req, res, (error) => {
      if (!error) return next();
      if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
      else if (!error.status) error.status = 400;
      next(error);
    });
  };
}

const cvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10 },
  fileFilter: (_req, file, callback) => {
    if (allowedCvMimeTypes.has(file.mimetype)) return callback(null, true);
    callback(Object.assign(new Error("CV must be a PDF, DOC वा DOCX फाइल"), { status: 415 }));
  },
}).single("cv");

router.post("/news-tip", publicSubmissionLimiter, (req, res, next) => {
  newsTipUpload(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}, submissionsController.createNewsTip);
router.post(
  "/service-enquiry",
  publicSubmissionLimiter,
  handleUpload(serviceEnquiryUpload),
  submissionsController.createServiceEnquiry,
);
router.post("/job-application", publicSubmissionLimiter, handleUpload(cvUpload), submissionsController.createJobApplication);
router.post("/buy-request", publicSubmissionLimiter, submissionsController.createBuyRequest);
router.get("/:type/assignees", authRequired, requireSubmissionPermission, submissionsController.listContactAssignees);
router.post("/:type", publicSubmissionLimiter, submissionsController.create);
router.get(
  "/job_application/:id/cv",
  authRequired,
  (req, res, next) => {
    req.params.type = "job_application";
    next();
  },
  requireSubmissionPermission,
  filesController.downloadJobApplicationCv,
);
router.get("/:type/:id/attachment", authRequired, requireSubmissionPermission, (req, res, next) => {
  if (req.params.type !== "contact") return res.status(404).json({ error: "Attachment not found" });
  filesController.downloadNewsTipAttachment(req, res, next);
});
router.get("/:type", authRequired, requireSubmissionPermission, submissionsController.list);
router.patch("/:type/:id", authRequired, requireSubmissionPermission, submissionsController.update);
router.delete("/:type/:id", authRequired, requireSubmissionPermission, submissionsController.remove);

export default router;
