// backend/src/config/db.js
import pg from "pg";
import { env } from "./env.js";

// DATE columns (closing dates, ad start/end, follow-ups) are calendar days, not
// instants. By default pg turns them into local-midnight Date objects, which
// serialize to the previous day in UTC for Nepal (UTC+5:45). Keep them as
// plain "YYYY-MM-DD" strings instead. 1082 is the Postgres DATE type OID.
pg.types.setTypeParser(1082, (value) => value);

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30000,
  // Every session uses the business timezone, so CURRENT_DATE / now()::date
  // mean "today in Nepal" regardless of the database server's own setting.
  options: `-c timezone=${env.dbTimezone}`,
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
    client.release();
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      // Connection is unusable; destroy it instead of returning it to the pool,
      // and surface the original error rather than the rollback failure.
      client.release(rollbackError);
      throw err;
    }
    client.release();
    throw err;
  }
}
