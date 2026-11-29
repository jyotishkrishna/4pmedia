import { z } from "zod";
import * as repo from "../db/modules.repo.js";

const idSchema = z.string().uuid();
const positivePage = z.coerce.number().int().min(1).max(100000).default(1);
const positiveLimit = z.coerce.number().int().min(1).max(50).default(12);

function validationError(res, result) {
  return res.status(400).json({
    error: "Validation failed",
    details: result.error.issues.map(({ path, message }) => ({
      field: path.join("."),
      message,
    })),
  });
}

export async function listJobs(req, res, next) {
  try {
    const parsed = z.object({
      q: z.string().trim().max(120).optional(),
      category: z.string().trim().max(120).optional(),
      location: z.string().trim().max(160).optional(),
      employmentType: z.string().trim().max(60).optional(),
      experience: z.string().trim().max(60).optional(),
      sort: z.enum(["latest", "deadline"]).optional(),
      page: positivePage,
      limit: positiveLimit,
    }).safeParse(req.query);
    if (!parsed.success) return validationError(res, parsed);
    res.json(await repo.listJobs(parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function getJob(req, res, next) {
  try {
    const parsed = idSchema.safeParse(req.params.id);
    if (!parsed.success) return res.status(400).json({ error: "Invalid job ID" });
    const job = await repo.getJob(parsed.data);
    if (!job) return res.status(404).json({ error: "Job not found" });
    res.json({ item: job });
  } catch (error) {
    next(error);
  }
}

export async function saveJob(req, res, next) {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "Invalid job ID" });
    const saved = await repo.saveJob(req.user.id, id.data);
    res.json({ saved: Boolean(saved) });
  } catch (error) {
    next(error);
  }
}

export async function unsaveJob(req, res, next) {
  try {
    await repo.unsaveJob(req.user.id, req.params.id);
    res.json({ saved: false });
  } catch (error) {
    next(error);
  }
}

export async function listSavedJobs(req, res, next) {
  try {
    res.json({ items: await repo.listSavedJobs(req.user.id) });
  } catch (error) {
    next(error);
  }
}

export async function getCandidateProfile(req, res, next) {
  try {
    res.json({ item: await repo.getCandidateProfile(req.user.id) });
  } catch (error) {
    next(error);
  }
}

export async function upsertCandidateProfile(req, res, next) {
  try {
    const item = await repo.upsertCandidateProfile(req.user.id, req.body);
    res.json({ item, message: "Professional profile saved" });
  } catch (error) {
    next(error);
  }
}

export async function getCompany(req, res, next) {
  try {
    res.json({ item: await repo.getCompany(req.user.id) });
  } catch (error) {
    next(error);
  }
}

export async function upsertCompany(req, res, next) {
  try {
    const item = await repo.upsertCompany(req.user.id, req.body);
    res.json({ item, message: "Company profile saved" });
  } catch (error) {
    next(error);
  }
}

export async function createJob(req, res, next) {
  try {
    const item = await repo.createJob(req.user.id, req.body);
    res.status(201).json({ item, message: "Job submitted for review" });
  } catch (error) {
    next(error);
  }
}

export async function listOwnerJobs(req, res, next) {
  try {
    res.json({ items: await repo.listOwnerJobs(req.user.id) });
  } catch (error) {
    next(error);
  }
}

export async function updateOwnerJob(req, res, next) {
  try {
    const item = await repo.updateOwnerJob(req.user.id, req.params.id, req.body);
    if (!item) return res.status(404).json({ error: "Job not found or not owned by this account" });
    res.json({ item, message: "Job updated" });
  } catch (error) {
    next(error);
  }
}

export async function listMarketplaceCategories(_req, res, next) {
  try {
    res.json({ items: await repo.listMarketplaceCategories() });
  } catch (error) {
    next(error);
  }
}

export async function listListings(req, res, next) {
  try {
    const parsed = z.object({
      q: z.string().trim().max(120).optional(),
      category: z.string().trim().max(120).optional(),
      location: z.string().trim().max(160).optional(),
      condition: z.string().trim().max(80).optional(),
      minPrice: z.coerce.number().finite().min(0).max(1000000000).optional(),
      maxPrice: z.coerce.number().finite().min(0).max(1000000000).optional(),
      sort: z.enum(["latest", "price_low", "price_high"]).optional(),
      page: positivePage,
      limit: positiveLimit,
    }).safeParse(req.query);
    if (!parsed.success) return validationError(res, parsed);
    res.json(await repo.listListings(parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function listDirectory(req, res, next) {
  try {
    const parsed = z.object({
      q: z.string().trim().max(120).optional(),
      category: z.string().trim().max(120).optional(),
      location: z.string().trim().max(160).optional(),
      province: z.string().trim().max(120).optional(),
      featured: z.enum(["true", "false"]).optional(),
      sort: z.enum(["latest", "name", "oldest"]).optional(),
      page: positivePage,
      limit: positiveLimit,
    }).safeParse(req.query);
    if (!parsed.success) return validationError(res, parsed);
    const data = parsed.data;
    res.json(await repo.listDirectory({
      ...data,
      featured: data.featured === "true",
    }));
  } catch (error) {
    next(error);
  }
}

export async function getDirectoryListing(req, res, next) {
  try {
    const parsed = idSchema.safeParse(req.params.id);
    if (!parsed.success) return res.status(400).json({ error: "Invalid listing ID" });
    const item = await repo.getDirectoryListing(parsed.data);
    if (!item) return res.status(404).json({ error: "Business listing not found" });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function getListing(req, res, next) {
  try {
    const item = await repo.getListing(req.params.id);
    if (!item) return res.status(404).json({ error: "Listing not found" });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function createListing(req, res, next) {
  try {
    const item = await repo.createListing(req.user.id, req.body);
    res.status(201).json({ item, message: "Advertisement submitted for review" });
  } catch (error) {
    next(error);
  }
}

export async function updateOwnerListing(req, res, next) {
  try {
    const item = await repo.updateOwnerListing(req.user.id, req.params.id, req.body);
    if (!item) return res.status(404).json({ error: "Listing not found or not owned by this account" });
    res.json({ item, message: "Listing updated" });
  } catch (error) {
    next(error);
  }
}

export async function deactivateOwnerListing(req, res, next) {
  try {
    const item = await repo.deactivateOwnerListing(req.user.id, req.params.id);
    if (!item) return res.status(404).json({ error: "Listing not found or not owned by this account" });
    res.json({ item, message: "Listing deactivated" });
  } catch (error) {
    next(error);
  }
}

export async function toggleFavorite(req, res, next) {
  try {
    const item = await repo.toggleFavorite(req.user.id, req.params.id);
    res.json(item);
  } catch (error) {
    next(error);
  }
}

export async function listFavorites(req, res, next) {
  try {
    res.json({ items: await repo.listFavorites(req.user.id) });
  } catch (error) {
    next(error);
  }
}

export async function createInquiry(req, res, next) {
  try {
    const item = await repo.createInquiry({
      listingId: req.params.id,
      buyerUserId: req.user?.id || null,
      payload: req.body,
    });
    res.status(201).json({ item, message: `Inquiry sent. Reference: ${item.reference_code}` });
  } catch (error) {
    if (error.code === "23503") return res.status(404).json({ error: "Listing not found" });
    next(error);
  }
}

export async function createReport(req, res, next) {
  try {
    const item = await repo.createReport({
      listingId: req.params.id,
      reporterUserId: req.user?.id || null,
      payload: req.body,
    });
    res.status(201).json({ item, message: "Report submitted for moderation" });
  } catch (error) {
    if (error.code === "23503") return res.status(404).json({ error: "Listing not found" });
    next(error);
  }
}
