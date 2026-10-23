// backend/src/config/db.js
import pg from "pg";
import { env } from "./env.js";

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30000,
});

pool.on("error", (err) => {
  // Idle client errors (e.g. connection dropped) — log, don't crash the process.
  console.error("[db] Unexpected error on idle client", err);
});

/** Simple query helper. Prefer this over importing `pool` directly in most code. */
export function query(text, params) {
  return pool.query(text, params);
}

/** Run a function inside a transaction; commits on success, rolls back on throw. */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
