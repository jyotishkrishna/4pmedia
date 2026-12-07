// backend/scripts/migrate.js
// Applies every .sql file in database/migrations, in filename order, inside a
// transaction each, and records what's been applied in a schema_migrations table
// so re-running this script is always safe (idempotent).
import "dotenv/config";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, "..", "database", "migrations");

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not set. Copy backend/.env.example to backend/.env and fill it in.");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString });
  await client.connect();

  try {
    await client.query("SELECT pg_advisory_lock(4, 444)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename    TEXT PRIMARY KEY,
        checksum    TEXT,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    await client.query("ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum TEXT");

    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    const { rows: appliedRows } = await client.query("SELECT filename, checksum FROM schema_migrations");
    const applied = new Map(appliedRows.map((row) => [row.filename, row.checksum]));

    let ran = 0;
    for (const file of files) {
      const source = readFileSync(path.join(MIGRATIONS_DIR, file), "utf-8");
      const sql = source.replace(/\r\n/gu, "\n");
      const checksum = createHash("sha256").update(sql).digest("hex");
      if (applied.has(file)) {
        const recordedChecksum = applied.get(file);
        if (recordedChecksum && recordedChecksum !== checksum) {
          throw new Error(`Applied migration was modified: ${file}`);
        }
        if (!recordedChecksum) {
          await client.query(
            "UPDATE schema_migrations SET checksum = $2 WHERE filename = $1 AND checksum IS NULL",
            [file, checksum],
          );
          console.warn(`[migrate] checksum baseline recorded for previously applied migration: ${file}`);
        }
        console.log(`[migrate] skip (already applied): ${file}`);
        continue;
      }
      console.log(`[migrate] applying: ${file}`);
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)",
          [file, checksum],
        );
        await client.query("COMMIT");
        ran++;
      } catch (err) {
        await client.query("ROLLBACK");
        console.error(`[migrate] FAILED on ${file}:`, err.message);
        throw err;
      }
    }
    console.log(`[migrate] done — ${ran} migration(s) applied, ${files.length - ran} already up to date.`);
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock(4, 444)");
    } finally {
      await client.end();
    }
  }
}

main().catch((err) => {
  console.error("[migrate] failed:", err.message);
  process.exitCode = 1;
});
