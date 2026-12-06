import { z } from "zod";
import { getPublishedNews, searchContent } from "../services/search.service.js";
import * as newsPipelineRepo from "../db/newsPipeline.repo.js";

const searchParams = z.object({
  type: z.enum(["all", "news", "business", "directory", "jobs", "marketplace"]).default("all"),
  q: z.string().trim().max(120).default(""),
  category: z.string().trim().max(100).optional(),
  location: z.string().trim().max(100).optional(),
  employmentType: z.string().trim().max(50).optional(),
  experience: z.string().trim().max(50).optional(),
  salary: z.enum(["negotiable"]).optional(),
  minSalary: z.coerce.number().finite().min(0).max(100000000).optional(),
  maxSalary: z.coerce.number().finite().min(0).max(100000000).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
}).refine((params) => params.minSalary === undefined
  || params.maxSalary === undefined
  || params.minSalary <= params.maxSalary, {
  message: "minSalary must not exceed maxSalary",
  path: ["minSalary"],
}).refine((params) => params.type === "jobs" || (
  params.employmentType === undefined
  && params.experience === undefined
  && params.salary === undefined
  && params.minSalary === undefined
  && params.maxSalary === undefined
), {
  message: "Job filters can only be used with type=jobs",
  path: ["type"],
});

export async function search(req, res, next) {
  const parsed = searchParams.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid search parameters",
      details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
    });
  }

  try {
    const result = await searchContent(parsed.data);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function listNewsCategories(_req, res, next) {
  try {
    res.json({ items: await newsPipelineRepo.listNewsCategories() });
  } catch (error) {
    next(error);
  }
}

const newsIdSchema = z.string().uuid();

/** GET /search/news/:id — one published news story for the public article page. */
export async function getNewsArticle(req, res, next) {
  const id = newsIdSchema.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "News article not found" });
  try {
    const item = await getPublishedNews(id.data);
    if (!item) return res.status(404).json({ error: "News article not found" });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}
