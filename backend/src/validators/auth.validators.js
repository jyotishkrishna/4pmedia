// backend/src/validators/auth.validators.js
import { z } from "zod";
import { optionalPhoneNumberSchema } from "./phone.validators.js";

export const registerSchema = z.object({
  accountType: z.enum(["public", "business"]).default("public"),
  businessType: z.enum(["employer", "seller", "business_owner"]).optional(),
  fullName: z.string().trim().min(2).max(200),
  email: z.string().trim().max(254).email().optional(),
  phone: optionalPhoneNumberSchema,
  // bcrypt silently ignores bytes past 72, so cap the UTF-8 byte length too.
  password: z.string().min(8).max(72)
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, {
      message: "Password must be at most 72 bytes",
    }),
}).refine((data) => data.email || data.phone, {
  message: "Either email or phone is required",
}).refine((data) => data.accountType === "business" || !data.businessType, {
  message: "businessType is only valid for business accounts",
  path: ["businessType"],
});

export const loginSchema = z.object({
  email: z.string().trim().max(254).email().optional(),
  phone: optionalPhoneNumberSchema,
  password: z.string().min(1).max(1024),
}).refine((data) => data.email || data.phone, {
  message: "Either email or phone is required",
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: z.string().min(12).max(72)
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72),
  confirmNewPassword: z.string().min(1).max(72),
}).strict().refine((data) => data.newPassword === data.confirmNewPassword, {
  message: "New passwords do not match",
  path: ["confirmNewPassword"],
}).refine((data) => data.currentPassword !== data.newPassword, {
  message: "New password must be different from the current password",
  path: ["newPassword"],
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().max(254).email().transform((email) => email.toLowerCase()),
}).strict();

export const passwordResetSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  newPassword: z.string().min(12).max(72)
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, {
      message: "Password must be at most 72 bytes",
    }),
}).strict();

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
