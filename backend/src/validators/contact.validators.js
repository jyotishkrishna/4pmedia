import { z } from "zod";

export const optionalEmailSchema = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().email().max(254).optional().nullable(),
);

export function requireEmailOrPhone(schema, emailField = "email", phoneField = "phone") {
  return schema.superRefine((data, context) => {
    if (data[emailField] || data[phoneField]) return;
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: [emailField],
      message: "Provide either an email address or phone number",
    });
  });
}
