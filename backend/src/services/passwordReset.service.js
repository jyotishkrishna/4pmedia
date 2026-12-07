import { createHash, randomBytes } from "node:crypto";

const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

export function generatePasswordResetToken() {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
  return { token, tokenHash, expiresAt };
}

export function hashPasswordResetToken(token) {
  return createHash("sha256").update(token).digest("hex");
}
