import test from "node:test";
import assert from "node:assert/strict";
import { registerSchema } from "../src/validators/auth.validators.js";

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
