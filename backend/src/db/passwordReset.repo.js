import { query, withTransaction } from "../config/db.js";

export async function storePasswordResetToken({ userId, tokenHash, expiresAt }, queryFn = query) {
  await queryFn(
    `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE
     SET token_hash = EXCLUDED.token_hash,
         expires_at = EXCLUDED.expires_at,
         created_at = now()`,
    [userId, tokenHash, expiresAt],
  );
}

export async function deletePasswordResetToken(userId, tokenHash, queryFn = query) {
  await queryFn(
    "DELETE FROM password_reset_tokens WHERE user_id = $1 AND token_hash = $2",
    [userId, tokenHash],
  );
}

export async function redeemPasswordReset({ tokenHash, passwordHash }, transaction = withTransaction) {
  return transaction(async (client) => {
    const { rows } = await client.query(
      `SELECT tokens.user_id
       FROM password_reset_tokens tokens
       JOIN users ON users.id = tokens.user_id
       WHERE tokens.token_hash = $1
         AND tokens.expires_at > now()
         AND users.is_active = TRUE
       FOR UPDATE OF tokens, users`,
      [tokenHash],
    );
    const userId = rows[0]?.user_id;
    if (!userId) return false;

    await client.query(
      `UPDATE users
       SET password_hash = $2, token_version = token_version + 1
       WHERE id = $1`,
      [userId, passwordHash],
    );
    await client.query(
      "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [userId],
    );
    await client.query("DELETE FROM password_reset_tokens WHERE user_id = $1", [userId]);
    return true;
  });
}
