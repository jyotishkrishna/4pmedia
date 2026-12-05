import { z } from "zod";
import { optionalPhoneNumberSchema } from "./phone.validators.js";

export const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      error: "Validation failed",
      details: result.error.issues.map(({ path, message }) => ({
        field: path.join("."),
        message,
      })),
    });
  }
  req.body = result.data;
  next();
};

// z.string().url() also accepts javascript:/data: URLs, which become stored XSS
// once rendered as links; only web URLs are valid here.
const httpUrlString = z.string().trim().url().max(2000).refine((value) => /^https?:\/\//iu.test(value), { message: "URL must use HTTP or HTTPS" });

const optionalText = (max) => z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().max(max).optional(),
);

export const candidateProfileSchema = z.object({
  headline: optionalText(240),
  objective: optionalText(10000),
  expected_salary: z.coerce.number().finite().min(0).max(100000000).optional(),
  availability: optionalText(80),
  preferred_categories: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  preferred_locations: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
  languages: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  certifications: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
  portfolio_url: z.preprocess(
    (value) => value === "" ? undefined : value,
    httpUrlString.optional(),
  ),
}).strict();

export const companySchema = z.object({
  name: z.string().trim().min(2).max(240),
  description: optionalText(10000),
  industry: optionalText(120),
  website: z.preprocess(
    (value) => value === "" ? undefined : value,
    httpUrlString.optional(),
  ),
  phone: optionalPhoneNumberSchema,
  email: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().trim().email().max(254).optional(),
  ),
  address: optionalText(240),
  province: optionalText(120),
  district: optionalText(120),
  city: optionalText(160),
}).strict();

const jobFields = z.object({
  title: z.string().trim().min(2).max(240),
  company_name: z.string().trim().min(2).max(240),
  category: z.string().trim().min(1).max(120),
  subcategory: optionalText(120),
  location: optionalText(160),
  province: optionalText(120),
  district: optionalText(120),
  employment_type: optionalText(60),
  experience_level: optionalText(60),
  vacancies: z.coerce.number().int().min(1).max(1000).default(1),
  salary_min: z.coerce.number().finite().min(0).max(100000000).optional(),
  salary_max: z.coerce.number().finite().min(0).max(100000000).optional(),
  salary_negotiable: z.coerce.boolean().optional(),
  description: z.string().trim().min(10).max(20000),
  responsibilities: optionalText(10000),
  requirements: optionalText(10000),
  benefits: optionalText(10000),
  application_url: z.preprocess(
    (value) => value === "" ? undefined : value,
    httpUrlString.optional(),
  ),
  application_instructions: optionalText(5000),
  closes_at: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().date().optional(),
  ),
  screening_questions: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
}).strict();
const salaryOrder = [
  (data) => data.salary_min === undefined || data.salary_max === undefined || data.salary_min <= data.salary_max,
  { message: "salary_min must not exceed salary_max", path: ["salary_min"] },
];
export const jobCreateSchema = jobFields.refine(...salaryOrder);
// Owner edits: same field rules as creation, every field optional, nothing else accepted.
export const jobUpdateSchema = jobFields.omit({ company_name: true, screening_questions: true })
  .partial().refine(...salaryOrder);

const listingFields = z.object({
  title: z.string().trim().min(3).max(240),
  category: z.string().trim().min(1).max(120),
  subcategory: optionalText(120),
  description: z.string().trim().min(10).max(20000),
  price: z.coerce.number().finite().min(0).max(1000000000).optional(),
  price_negotiable: z.coerce.boolean().optional(),
  condition: z.enum(["New", "Like New", "Used", "Refurbished"]),
  brand: optionalText(120),
  specifications: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  location: optionalText(160),
  province: optionalText(120),
  district: optionalText(120),
  seller_name: z.string().trim().min(2).max(200),
  seller_phone: optionalPhoneNumberSchema,
}).strict();
export const listingCreateSchema = listingFields;
export const listingUpdateSchema = listingFields.extend({
  whatsapp: optionalPhoneNumberSchema,
}).partial();

export const inquirySchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().trim().email().max(254).optional(),
  ),
  phone: optionalPhoneNumberSchema,
  message: z.string().trim().min(5).max(5000),
  consent: z.literal("true"),
}).strict().refine((data) => data.email || data.phone, {
  message: "Email or phone is required",
  path: ["phone"],
});

export const reportSchema = z.object({
  reason: z.enum([
    "Misleading information",
    "Prohibited item",
    "Scam or fraud",
    "Duplicate listing",
    "Incorrect category",
    "Other",
  ]),
  details: optionalText(5000),
}).strict();
