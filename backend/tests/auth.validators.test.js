import test from "node:test";
import assert from "node:assert/strict";
import { changePasswordSchema, registerSchema } from "../src/validators/auth.validators.js";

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
