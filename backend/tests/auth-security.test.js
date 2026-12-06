import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { env } from "../src/config/env.js";
import { signAccessToken, verifyAccessToken } from "../src/services/token.service.js";
import { verifyPassword, hashPassword } from "../src/services/password.service.js";
import { errorHandler, notFoundHandler } from "../src/middleware/errorHandler.js";
import { ensureStaff, requireAccountType, requirePermission } from "../src/middleware/requireRole.middleware.js";
import { authRequired } from "../src/middleware/auth.middleware.js";
import { registerSchema, loginSchema } from "../src/validators/auth.validators.js";

function mockRes() {
  return {
    statusCode: 200,
    body: undefined,
    headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; this.headersSent = true; return this; },
  };
}

test("access tokens are HS256 and verification rejects other algorithms", () => {
  const token = signAccessToken({ id: "u1", account_type: "public", token_version: 0 });
  assert.equal(jwt.decode(token, { complete: true }).header.alg, "HS256");
  assert.equal(verifyAccessToken(token).sub, "u1");

  const hs512 = jwt.sign({ sub: "u1" }, env.jwtAccessSecret, { algorithm: "HS512" });
  assert.throws(() => verifyAccessToken(hs512));

  const unsigned = jwt.sign({ sub: "u1" }, null, { algorithm: "none" });
  assert.throws(() => verifyAccessToken(unsigned));
});

test("expired access tokens are rejected", () => {
  const expired = jwt.sign({ sub: "u1", exp: Math.floor(Date.now() / 1000) - 10 }, env.jwtAccessSecret, { algorithm: "HS256" });
  assert.throws(() => verifyAccessToken(expired), /expired/);
});

test("verifyPassword is false for missing hashes and non-string input", async () => {
  assert.equal(await verifyPassword("anything", null), false);
  assert.equal(await verifyPassword({ toString: () => "x" }, "$2b$04$abcdefghijklmnopqrstuv"), false);
  const hash = await hashPassword("correct horse battery");
  assert.equal(await verifyPassword("correct horse battery", hash), true);
  assert.equal(await verifyPassword("wrong", hash), false);
});

test("error handler hides internal 500 messages and maps bad identifiers to 400", () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const res500 = mockRes();
    errorHandler(new Error("relation \"users\" does not exist"), {}, res500, () => {});
    assert.equal(res500.statusCode, 500);
    assert.equal(res500.body.error, "Internal server error");

    const resUuid = mockRes();
    errorHandler(Object.assign(new Error("invalid input syntax for type uuid: \"x\""), { code: "22P02" }), {}, resUuid, () => {});
    assert.equal(resUuid.statusCode, 400);
    assert.doesNotMatch(resUuid.body.error, /uuid: "x"/);

    const res400 = mockRes();
    errorHandler(Object.assign(new Error("Bad JSON"), { status: 400 }), {}, res400, () => {});
    assert.equal(res400.statusCode, 400);
    assert.equal(res400.body.error, "Bad JSON");

    const malformedJson = mockRes();
    errorHandler(Object.assign(new Error("Unexpected token: sensitive body text"), {
      status: 400,
      type: "entity.parse.failed",
    }), {}, malformedJson, () => {});
    assert.equal(malformedJson.statusCode, 400);
    assert.equal(malformedJson.body.error, "Request body must contain valid JSON.");
    assert.doesNotMatch(malformedJson.body.error, /sensitive body text/);

    const sent = mockRes();
    sent.headersSent = true;
    let forwarded = null;
    const err = new Error("stream broke");
    errorHandler(err, {}, sent, (e) => { forwarded = e; });
    assert.equal(forwarded, err);
  } finally {
    console.error = originalError;
  }
});

test("unknown API routes return a clear 404 without exposing the request URL", () => {
  const res = mockRes();
  notFoundHandler({ method: "GET", originalUrl: "/api/v1/private?token=secret" }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, "The requested endpoint was not found.");
  assert.doesNotMatch(res.body.error, /private|secret/);
});

test("staff guards reject anonymous and non-staff users before touching the database", async () => {
  const anon = mockRes();
  assert.equal(ensureStaff({}, anon), false);
  assert.equal(anon.statusCode, 401);

  const publicUser = mockRes();
  assert.equal(ensureStaff({ user: { id: "u", accountType: "public" } }, publicUser), false);
  assert.equal(publicUser.statusCode, 403);
  assert.equal(publicUser.body.error, "This action is available to staff accounts only.");

  const res = mockRes();
  let called = false;
  await requirePermission("users.manage")({ user: { id: "u", accountType: "business" } }, res, () => { called = true; });
  assert.equal(called, false);
  assert.equal(res.statusCode, 403);

  const denied = mockRes();
  await requirePermission("users.manage")({
    user: { id: "u", accountType: "staff" },
    permissionsPromise: Promise.resolve([]),
  }, denied, () => { called = true; });
  assert.equal(called, false);
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.body.error, "You do not have permission to perform this action.");

  const resType = mockRes();
  requireAccountType("business")({ user: { accountType: "public" } }, resType, () => { called = true; });
  assert.equal(called, false);
  assert.equal(resType.statusCode, 403);
});

test("authRequired rejects missing and forged tokens with 401", async () => {
  const missing = mockRes();
  await authRequired({ headers: {} }, missing, () => assert.fail("must not call next"));
  assert.equal(missing.statusCode, 401);

  const forged = jwt.sign({ sub: "u1", tokenVersion: 0 }, "not-the-real-secret", { algorithm: "HS256" });
  const res = mockRes();
  await authRequired({ headers: { authorization: `Bearer ${forged}` } }, res, () => assert.fail("must not call next"));
  assert.equal(res.statusCode, 401);
});

test("registration caps passwords at 72 UTF-8 bytes (bcrypt truncation)", () => {
  const base = { fullName: "Test User", email: "user@example.com" };
  assert.equal(registerSchema.safeParse({ ...base, password: "a".repeat(72) }).success, true);
  // 30 Devanagari characters = 90 bytes: under 72 chars but over bcrypt's limit.
  assert.equal(registerSchema.safeParse({ ...base, password: "क".repeat(30) }).success, false);
});

test("login input is bounded", () => {
  assert.equal(loginSchema.safeParse({ email: "user@example.com", password: "x".repeat(1025) }).success, false);
  assert.equal(loginSchema.safeParse({ phone: "9".repeat(21), password: "secret" }).success, false);
  assert.equal(loginSchema.safeParse({ email: " user@example.com ", password: "secret" }).success, true);
});
