import test from "node:test";
import assert from "node:assert/strict";
import { paymentCreateSchema, paymentUpdateSchema, renewalSchema } from "../src/validators/commercial.validators.js";

test("premium renewal payments require a linked subscription", () => {
  const renewal = {
    customer_name: "Test Customer",
    purpose: "premium",
    transaction_type: "renewal",
    gateway: "khalti",
    amount: 1200,
  };

  assert.equal(paymentCreateSchema.safeParse(renewal).success, false);
  assert.equal(paymentCreateSchema.safeParse({
    ...renewal,
    subscription_id: "2e786d72-dc3c-4a04-9b8c-027244113243",
  }).success, true);
});

test("direct subscription renewal only records a manual payment", () => {
  assert.equal(renewalSchema.safeParse({ amount: 1200, gateway: "manual" }).success, true);
  assert.equal(renewalSchema.safeParse({ amount: 1200, gateway: "esewa" }).success, false);
  assert.equal(renewalSchema.safeParse({ amount: 1200, gateway: "khalti" }).success, false);
});

test("premium wallet payments support staff-entered verified amounts", () => {
  assert.equal(paymentCreateSchema.safeParse({
    customer_name: "Business Owner",
    purpose: "premium",
    amount: 0,
    gateway: "esewa_wallet",
  }).success, true);
  assert.equal(paymentUpdateSchema.safeParse({ status: "success", amount: 1200 }).success, true);
  assert.equal(paymentUpdateSchema.safeParse({ status: "success", amount: 0 }).success, false);
});
