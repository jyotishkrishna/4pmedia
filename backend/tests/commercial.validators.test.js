import test from "node:test";
import assert from "node:assert/strict";
import { createCheckoutForPayment } from "../src/controllers/commercial.controller.js";
import {
  paymentCreateSchema,
  paymentUpdateSchema,
  refundSchema,
  renewalSchema,
} from "../src/validators/commercial.validators.js";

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

test("online gateway payments require a positive amount without blocking zero-value manual records", async () => {
  const payment = { customer_name: "QA Business", amount: 0 };
  assert.equal(paymentCreateSchema.safeParse({ ...payment, gateway: "manual" }).success, true);
  assert.equal(paymentCreateSchema.safeParse({ ...payment, gateway: "esewa_wallet" }).success, true);
  assert.equal(paymentCreateSchema.safeParse({ ...payment, gateway: "esewa" }).success, false);
  assert.equal(paymentCreateSchema.safeParse({ ...payment, gateway: "khalti" }).success, false);
  assert.equal(paymentCreateSchema.safeParse({ ...payment, amount: 0.01, gateway: "esewa" }).success, true);
  await assert.rejects(
    createCheckoutForPayment({ status: "pending", gateway: "esewa", amount: "0" }),
    (error) => error.status === 400 && /greater than zero/.test(error.message),
  );
});

test("payment amounts match the NUMERIC(12,2) database limit", () => {
  const maximum = 9999999999.99;
  const payment = { customer_name: "QA Business", gateway: "manual" };
  assert.equal(paymentCreateSchema.safeParse({ ...payment, amount: maximum }).success, true);
  assert.equal(paymentCreateSchema.safeParse({ ...payment, amount: 10000000000 }).success, false);
  assert.equal(paymentUpdateSchema.safeParse({ amount: maximum }).success, true);
  assert.equal(paymentUpdateSchema.safeParse({ amount: 10000000000 }).success, false);
  assert.equal(refundSchema.safeParse({ amount: maximum }).success, true);
  assert.equal(refundSchema.safeParse({ amount: 10000000000 }).success, false);
  assert.equal(renewalSchema.safeParse({ amount: maximum }).success, true);
  assert.equal(renewalSchema.safeParse({ amount: 10000000000 }).success, false);
});
