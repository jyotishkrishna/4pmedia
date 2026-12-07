import test from "node:test";
import assert from "node:assert/strict";
import {
  changePasswordSchema,
  passwordResetRequestSchema,
  passwordResetSchema,
  registerSchema,
} from "../src/validators/auth.validators.js";

const validRegistration = {
  fullName: "Test User",
  email: "user@example.com",
  password: "secure-password",
};

test("registration distinguishes public users and business account categories", () => {
  assert.equal(registerSchema.safeParse(validRegistration).success, true);
  assert.equal(registerSchema.safeParse({
    ...validRegistration,
    accountType: "business",
    businessType: "employer",
  }).success, true);
  assert.equal(registerSchema.safeParse({
    ...validRegistration,
    accountType: "business",
    businessType: "seller",
  }).success, true);
  assert.equal(registerSchema.safeParse({
    ...validRegistration,
    businessType: "seller",
  }).success, false);
  assert.equal(registerSchema.safeParse({
    ...validRegistration,
    accountType: "business",
    businessType: "administrator",
  }).success, false);
});

test("Super Admin password changes require a strong matching new password", () => {
  const validChange = {
    currentPassword: "current-password",
    newPassword: "a-strong-new-password",
    confirmNewPassword: "a-strong-new-password",
  };
  assert.equal(changePasswordSchema.safeParse(validChange).success, true);
  assert.equal(changePasswordSchema.safeParse({
    ...validChange,
    confirmNewPassword: "different-password",
  }).success, false);
  assert.equal(changePasswordSchema.safeParse({
    ...validChange,
    newPassword: "short",
    confirmNewPassword: "short",
  }).success, false);
  assert.equal(changePasswordSchema.safeParse({
    ...validChange,
    newPassword: "current-password",
    confirmNewPassword: "current-password",
  }).success, false);
  assert.equal(changePasswordSchema.safeParse({
    ...validChange,
    extra: "unexpected",
  }).success, false);
});

test("password recovery request accepts only a valid email address", () => {
  assert.equal(passwordResetRequestSchema.safeParse({ email: "user@example.com" }).success, true);
  assert.equal(passwordResetRequestSchema.safeParse({ email: "invalid" }).success, false);
  assert.equal(passwordResetRequestSchema.safeParse({ email: "user@example.com", extra: true }).success, false);
});

test("password recovery rejects malformed tokens and passwords over bcrypt's byte limit", () => {
  assert.equal(passwordResetSchema.safeParse({
    token: "A".repeat(43),
    newPassword: "a-strong-password",
  }).success, true);
  assert.equal(passwordResetSchema.safeParse({
    token: "invalid",
    newPassword: "a-strong-password",
  }).success, false);
  assert.equal(passwordResetSchema.safeParse({
    token: "A".repeat(43),
    newPassword: "क".repeat(25),
  }).success, false);
});
