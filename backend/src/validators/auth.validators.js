// backend/src/validators/auth.validators.js
import { z } from "zod";

export const registerSchema = z.object({
  accountType: z.enum(["public", "business"]).default("public"),
  businessType: z.enum(["employer", "seller", "business_owner"]).optional(),
  fullName: z.string().min(2).max(200),
  email: z.string().email().optional(),
  phone: z.string().min(7).max(20).optional(),
  password: z.string().min(8).max(72),
}).refine((data) => data.email || data.phone, {
  message: "Either email or phone is required",
}).refine((data) => data.accountType === "business" || !data.businessType, {
  message: "businessType is only valid for business accounts",
  path: ["businessType"],
});

export const loginSchema = z.object({
  email: z.string().email().optional(),
  phone: z.string().optional(),
  password: z.string().min(1),
}).refine((data) => data.email || data.phone, {
  message: "Either email or phone is required",
});

export function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Validation failed", details: result.error.flatten() });
    }
    req.body = result.data;
    next();
  };
}
