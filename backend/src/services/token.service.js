// backend/src/services/token.service.js
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { env } from "../config/env.js";

const ACCESS_TTL = "15m";
const REFRESH_TTL_DAYS = 30;
// Pin the algorithm on both sign and verify so a token can never choose how it
// is verified (e.g. "none" or an algorithm-confusion attack).
const JWT_ALGORITHM = "HS256";

/** Short-lived JWT carried in the Authorization header on every API request. */
export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      accountType: user.account_type,
      businessType: user.business_type || null,
      roles: user.roles || [],
      tokenVersion: user.token_version,
    },
    env.jwtAccessSecret,
    { expiresIn: ACCESS_TTL, algorithm: JWT_ALGORITHM }
  );
}

export function verifyAccessToken(token) {
  // throws if invalid/expired
  return jwt.verify(token, env.jwtAccessSecret, { algorithms: [JWT_ALGORITHM] });
}

/** Opaque refresh token: random bytes, only the SHA-256 hash is stored in `sessions`. */
export function generateRefreshToken() {
  const token = crypto.randomBytes(48).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
  return { token, tokenHash, expiresAt };
}

export function hashRefreshToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}
