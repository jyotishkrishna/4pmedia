import { z } from "zod";

const optionalText = (max) => z.string().trim().max(max).optional().default("");
const optionalUrl = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().url().max(2000).optional(),
);
const httpUrl = optionalUrl.refine((value) => !value || /^https?:\/\//i.test(value), {
  message: "URL must use HTTP or HTTPS",
});
const phone = z.string().trim().min(7).max(30);

/**
 * Free → Premium upgrade (or renewal) for an existing listing.
 * Ownership is proven with the listing's public LST- reference code plus the
 * email used at submission — free listings have no linked user account.
 */
export const premiumUpgradeSchema = z.object({
  listing_reference: z.string().trim().toUpperCase().regex(/^LST-[A-F0-9]{8}$/, {
    message: "Listing reference must look like LST-XXXXXXXX",
  }),
  email: z.string().trim().email().max(254),
  gateway: z.enum(["esewa_wallet", "khalti_wallet"]),
  payment_reference: optionalText(160),
  consent: z.literal("true"),
}).strict();

export const premiumDirectorySchema = z.object({
  business_name: z.string().trim().min(2).max(240),
  tagline: optionalText(240),
  category: z.string().trim().min(1).max(120),
  registration_number: optionalText(100),
  established_year: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.coerce.number().int().min(1800).max(new Date().getFullYear()).optional(),
  ),
  phone,
  secondary_phone: optionalText(30),
  email: z.string().trim().email().max(254),
  website: httpUrl,
  physical_address: z.string().trim().min(5).max(500),
  city: optionalText(120),
  province: optionalText(120),
  description: z.string().trim().min(500).max(5000),
  highlights: z.string().trim().max(1000).optional().default(""),
  working_hours: optionalText(500),
  promotional_video_url: httpUrl,
  facebook_url: httpUrl,
  instagram_url: httpUrl,
  linkedin_url: httpUrl,
  tiktok_url: httpUrl,
  whatsapp: optionalText(30),
  contact_person: z.string().trim().min(2).max(200),
  products_services_json: z.string().max(30000),
  consent: z.literal("true"),
  gateway: z.enum(["esewa_wallet", "khalti_wallet"]),
  payment_reference: optionalText(160),
}).strict().superRefine((data, context) => {
  const words = data.description.split(/\s+/u).filter(Boolean).length;
  if (words < 200 || words > 500) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["description"],
      message: "Description must contain between 200 and 500 words",
    });
  }
  const highlights = data.highlights.split(/\r?\n/u).map((item) => item.trim()).filter(Boolean);
  if (highlights.length > 10 || highlights.some((item) => item.length > 80)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["highlights"],
      message: "Add up to 10 highlights, each no longer than 80 characters",
    });
  }
  if (data.promotional_video_url) {
    const hostname = new URL(data.promotional_video_url).hostname.toLowerCase();
    if (!["youtube.com", "www.youtube.com", "youtu.be", "www.youtu.be", "vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(hostname)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["promotional_video_url"],
        message: "Promotional video must be a YouTube or Vimeo URL",
      });
    }
  }
});

export const productsServicesSchema = z.array(z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().min(2).max(1000),
  price: z.string().trim().max(120).optional().default(""),
}).strict()).min(1).max(10);

export const directoryEnquirySchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.string().trim().email().max(254),
  phone,
  message: z.string().trim().min(5).max(2000),
  consent: z.preprocess((value) => value === true || value === "true", z.literal(true)),
}).strict();
