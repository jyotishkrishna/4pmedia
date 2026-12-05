import { z } from "zod";

export const phoneNumberSchema = z.string().trim().min(7).max(30)
  .regex(/^\+?[0-9()\s.-]+$/u, {
    message: "Use digits with an optional leading +, spaces, parentheses, periods or hyphens",
  })
  .refine((value) => {
    const digits = value.replace(/\D/gu, "").length;
    return digits >= 7 && digits <= 15;
  }, {
    message: "Phone numbers must contain 7 to 15 digits",
  });

export const optionalPhoneNumberSchema = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  phoneNumberSchema.optional().nullable(),
);
