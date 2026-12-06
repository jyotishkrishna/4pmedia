import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authRequired, authOptional } from "../middleware/auth.middleware.js";
import { requireAccountType } from "../middleware/requireRole.middleware.js";
import * as controller from "../controllers/modules.controller.js";
import {
  validate,
  candidateProfileSchema,
  companySchema,
  jobCreateSchema,
  listingCreateSchema,
  inquirySchema,
  reportSchema,
} from "../validators/modules.validators.js";

const router = Router();
const inquiryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });
const reportLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10 });

function requireBusinessType(type) {
  return (req, res, next) => {
    if (req.user?.accountType !== "business" || req.user?.businessType !== type) {
      return res.status(403).json({ error: `${type} account required` });
    }
    next();
  };
}

router.get("/jobs", controller.listJobs);
router.get("/filter-options", controller.listPublicFilterOptions);
router.get("/jobs/saved", authRequired, controller.listSavedJobs);
router.get("/jobs/:id", controller.getJob);
router.post("/jobs/:id/save", authRequired, controller.saveJob);
router.delete("/jobs/:id/save", authRequired, controller.unsaveJob);
router.get("/candidate/profile", authRequired, controller.getCandidateProfile);
router.put("/candidate/profile", authRequired, validate(candidateProfileSchema), controller.upsertCandidateProfile);
router.get("/employer/company", authRequired, requireAccountType("business"), controller.getCompany);
router.put("/employer/company", authRequired, requireAccountType("business"), validate(companySchema), controller.upsertCompany);
router.get("/employer/jobs", authRequired, requireAccountType("business"), controller.listOwnerJobs);
router.post("/employer/jobs", authRequired, requireAccountType("business"), validate(jobCreateSchema), controller.createJob);
router.patch("/employer/jobs/:id", authRequired, requireAccountType("business"), controller.updateOwnerJob);

router.get("/directory", controller.listDirectory);
router.get("/directory/:id", controller.getDirectoryListing);

router.get("/marketplace/categories", controller.listMarketplaceCategories);
router.get("/marketplace", controller.listListings);
router.get("/marketplace/favorites", authRequired, controller.listFavorites);
router.get("/marketplace/:id", controller.getListing);
router.post("/marketplace", authRequired, validate(listingCreateSchema), controller.createListing);
router.patch("/marketplace/:id", authRequired, controller.updateOwnerListing);
router.delete("/marketplace/:id", authRequired, controller.deactivateOwnerListing);
router.post("/marketplace/:id/favorite", authRequired, controller.toggleFavorite);
router.post("/marketplace/:id/inquiries", inquiryLimiter, authOptional, validate(inquirySchema), controller.createInquiry);
router.post("/marketplace/:id/reports", reportLimiter, authOptional, validate(reportSchema), controller.createReport);

export default router;
