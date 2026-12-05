import { Router } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { authRequired } from "../middleware/auth.middleware.js";
import { requireSubmissionPermission } from "../middleware/submissionPermission.middleware.js";
import * as filesController from "../controllers/files.controller.js";
import { handleUpload } from "./files.routes.js";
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
function singleFileUpload({ field, maxBytes, fields, allowed, message }) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields },
    fileFilter: (_req, file, callback) => {
      if (allowed.has(file.mimetype)) return callback(null, true);
      callback(Object.assign(new Error(message), { status: 415 }));
    },
  }).single(field);
}

const tipAttachmentMessage = "Attachment must be a JPG, PNG, WebP image or PDF";
const newsTipUpload = singleFileUpload({
  field: "attachment", maxBytes: 10 * 1024 * 1024, fields: 4, allowed: allowedTipMimeTypes, message: tipAttachmentMessage,
});
const serviceEnquiryUpload = singleFileUpload({
  field: "attachment", maxBytes: 10 * 1024 * 1024, fields: 12, allowed: allowedTipMimeTypes, message: tipAttachmentMessage,
});


const cvUpload = singleFileUpload({
  field: "cv", maxBytes: 5 * 1024 * 1024, fields: 10, allowed: allowedCvMimeTypes, message: "CV must be a PDF, DOC वा DOCX फाइल",
});

// Double opt-in link from the newsletter confirmation email (always a 302).
const newsletterConfirmLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30 });
router.get("/newsletter/confirm", newsletterConfirmLimiter, submissionsController.confirmNewsletter);

router.post("/news-tip", publicSubmissionLimiter, handleUpload(newsTipUpload), submissionsController.createNewsTip);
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
