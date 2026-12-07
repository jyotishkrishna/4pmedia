import "dotenv/config";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import pg from "pg";
import { env } from "../src/config/env.js";
import { hashPassword } from "../src/services/password.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, "..", "database", "migrations");

async function ask(question) {
  const terminal = readline.createInterface({ input: stdin, output: stdout });
  try {
    return (await terminal.question(question)).trim();
  } finally {
    terminal.close();
  }
}

async function askHidden(question) {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error("Run this command in an interactive terminal so the password can be hidden.");
  }

  return new Promise((resolve, reject) => {
    let password = "";
    const onData = (chunk) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          finish(new Error("Admin creation cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          // On Windows a line break left over from the previous readline prompt
          // can arrive here first; ignore it instead of submitting "".
          if (!password) continue;
          stdout.write("\n");
          finish(null, password);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          password = Array.from(password).slice(0, -1).join("");
        } else if (character >= " ") {
          password += character;
        }
      }
    };

    function finish(error, value) {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      if (error) reject(error);
      else resolve(value);
    }

    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function verifyMigrations(client) {
  const { rows } = await client.query(
    "SELECT to_regclass('public.schema_migrations') AS migrations_table",
  );
  if (!rows[0].migrations_table) {
    throw new Error("Database migrations are not applied. Run `npm run migrate` first.");
  }

  const migrationFiles = readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const appliedResult = await client.query("SELECT filename FROM schema_migrations");
  const applied = new Set(appliedResult.rows.map((row) => row.filename));
  const missing = migrationFiles.filter((file) => !applied.has(file));
  if (missing.length) {
    throw new Error(`Database migrations are incomplete (${missing.join(", ")}). Run \`npm run migrate\` first.`);
  }
}

async function main() {
  const client = new pg.Client({ connectionString: env.databaseUrl });
  await client.connect();
  try {
    await verifyMigrations(client);

    const fullName = await ask("Admin full name: ");
    const email = (await ask("Admin email: ")).toLowerCase();
    if (!fullName || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a name and a valid email address.");
    }

    let password = "";
    for (let attempt = 1; ; attempt += 1) {
      password = await askHidden("Password (12-72 characters): ");
      let problem = "";
      // bcrypt ignores bytes past 72, so multi-byte passwords are capped by bytes too.
      if (password.length < 12 || password.length > 72 || Buffer.byteLength(password, "utf8") > 72) {
        problem = `Password must be between 12 and 72 characters (you entered ${password.length}).`;
      } else if (password !== (await askHidden("Confirm password: "))) {
        problem = "Passwords do not match.";
      }
      if (!problem) break;
      if (attempt >= 3) throw new Error(problem);
      console.log(`[admin:create] ${problem} Please try again.`);
    }

    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["4p-initial-super-admin"]);
      const existing = await client.query(
        `SELECT users.email
         FROM users
         JOIN user_roles ON user_roles.user_id = users.id
         JOIN roles ON roles.id = user_roles.role_id
         WHERE roles.key = 'super_admin'
         LIMIT 1`,
      );
      if (existing.rowCount) {
        throw new Error("A Super Admin already exists. Ask an existing admin to invite staff.");
      }

      const passwordHash = await hashPassword(password);
      const userResult = await client.query(
        `INSERT INTO users (account_type, email, password_hash, full_name)
         VALUES ('staff', $1, $2, $3)
         RETURNING id`,
        [email, passwordHash, fullName],
      );
      const roleResult = await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT $1, id FROM roles WHERE key = 'super_admin'
         RETURNING user_id`,
        [userResult.rows[0].id],
      );
      if (!roleResult.rowCount) {
        throw new Error("The super_admin role is missing. Verify all migrations were applied.");
      }
      await client.query("COMMIT");
      console.log(`Super Admin created for ${email}. Sign in separately at ${new URL("/admin", env.frontendBaseUrl)}.`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`[admin:create] ${error.message}`);
  process.exitCode = 1;
});
