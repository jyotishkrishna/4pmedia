// backend/src/db/sessions.repo.js
import { query } from "../config/db.js";

export async function createSession({ userId, refreshTokenHash, expiresAt, userAgent, ipAddress }) {
  const { rows } = await query(
    `INSERT INTO sessions (user_id, refresh_token_hash, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [userId, refreshTokenHash, expiresAt, userAgent || null, ipAddress || null]
  );
  return rows[0];
}

export async function findActiveByTokenHash(tokenHash) {
  const { rows } = await query(
    `SELECT * FROM sessions
     WHERE refresh_token_hash = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [tokenHash]
  );
  return rows[0] || null;
}

export async function revoke(sessionId) {
  await query("UPDATE sessions SET revoked_at = now() WHERE id = $1", [sessionId]);
}

export async function revokeAllForUser(userId) {
  await query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [userId]);
}
