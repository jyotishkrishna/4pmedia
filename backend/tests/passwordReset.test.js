import test from "node:test";
import assert from "node:assert/strict";
import {
  passwordResetRequestSchema,
  passwordResetSchema,
} from "../src/validators/auth.validators.js";
import {
  generatePasswordResetToken,
  hashPasswordResetToken,
} from "../src/services/passwordReset.service.js";
import {
  redeemPasswordReset,
  storePasswordResetToken,
} from "../src/db/passwordReset.repo.js";

test("password reset tokens are random, hashed, and expire after 30 minutes", () => {
  const first = generatePasswordResetToken();
  const second = generatePasswordResetToken();
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.token, second.token);
  assert.equal(first.tokenHash, hashPasswordResetToken(first.token));
  assert.notEqual(first.token, first.tokenHash);
  assert.ok(first.expiresAt.getTime() >= Date.now() + 29 * 60 * 1000);
  assert.ok(first.expiresAt.getTime() <= Date.now() + 30 * 60 * 1000);
});

test("password recovery validation normalizes email and enforces strong reset passwords", () => {
  assert.equal(
    passwordResetRequestSchema.parse({ email: "  User@Example.com " }).email,
    "user@example.com",
  );
  assert.equal(passwordResetRequestSchema.safeParse({ email: "not-an-email" }).success, false);

  const valid = { token: "A".repeat(43), newPassword: "a-strong-password" };
  assert.equal(passwordResetSchema.safeParse(valid).success, true);
  assert.equal(passwordResetSchema.safeParse({ ...valid, token: "short" }).success, false);
  assert.equal(passwordResetSchema.safeParse({ ...valid, newPassword: "short" }).success, false);
  assert.equal(passwordResetSchema.safeParse({
    ...valid,
    newPassword: "क".repeat(25),
  }).success, false);
  assert.equal(passwordResetSchema.safeParse({ ...valid, unexpected: true }).success, false);
});

test("password reset persistence stores only the token hash and replaces prior tokens", async () => {
  let call;
  await storePasswordResetToken({
    userId: "user-1",
    tokenHash: "a".repeat(64),
    expiresAt: new Date("2030-01-01T00:00:00Z"),
  }, async (...args) => { call = args; });

  assert.match(call[0], /ON CONFLICT \(user_id\) DO UPDATE/);
  assert.equal(call[1][1], "a".repeat(64));
  assert.doesNotMatch(call[0], /token\s*\)/i);
});

test("redeeming a valid password reset updates password and atomically revokes sessions", async () => {
  const statements = [];
  const redeemed = await redeemPasswordReset({
    tokenHash: "a".repeat(64),
    passwordHash: "bcrypt-hash",
  }, async (callback) => callback({
    async query(sql, params) {
      statements.push({ sql, params });
      if (sql.startsWith("SELECT")) return { rows: [{ user_id: "user-1" }] };
      return { rows: [], rowCount: 1 };
    },
  }));

  assert.equal(redeemed, true);
  assert.match(statements[0].sql, /FOR UPDATE OF tokens, users/);
  assert.match(statements[1].sql, /token_version = token_version \+ 1/);
  assert.deepEqual(statements[1].params, ["user-1", "bcrypt-hash"]);
  assert.match(statements[2].sql, /UPDATE sessions SET revoked_at/);
  assert.match(statements[3].sql, /DELETE FROM password_reset_tokens/);
});

test("invalid or expired password reset tokens do not change account or session state", async () => {
  const statements = [];
  const redeemed = await redeemPasswordReset({
    tokenHash: "b".repeat(64),
    passwordHash: "bcrypt-hash",
  }, async (callback) => callback({
    async query(sql) {
      statements.push(sql);
      return { rows: [] };
    },
  }));

  assert.equal(redeemed, false);
  assert.equal(statements.length, 1);
});
