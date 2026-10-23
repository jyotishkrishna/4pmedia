import { z } from "zod";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readdir, stat, unlink } from "node:fs/promises";
import { readFileSync, createReadStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { query } from "../config/db.js";
import { env } from "../config/env.js";
import * as activityLog from "../services/activityLog.service.js";
import { recordActivity } from "../services/activityLog.service.js";

const execFileAsync = promisify(execFile);
const backupDir = path.resolve(process.cwd(), "storage", "backups");

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const activityQuerySchema = listQuerySchema.extend({
  action: z.string().trim().max(80).optional(),
  actorId: z.string().uuid().optional(),
});

const loginQuerySchema = listQuerySchema.extend({
  status: z.enum(["success", "failed"]).optional(),
});

const revokeSchema = z.object({ sessionId: z.string().uuid() }).strict();

function validationError(res, parsed) {
  return res.status(400).json({
    error: "Validation failed",
    details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

export async function listActivity(req, res, next) {
  const parsed = activityQuerySchema.safeParse(req.query);
  if (!parsed.success) return validationError(res, parsed);
  try {
    res.json(await activityLog.listActivity(parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function listLoginHistory(req, res, next) {
  const parsed = loginQuerySchema.safeParse(req.query);
  if (!parsed.success) return validationError(res, parsed);
  try {
    res.json(await activityLog.listLoginHistory(parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function listSessions(req, res, next) {
  try {
    const userId = typeof req.query.userId === "string" && req.query.userId.length > 10
      ? req.query.userId
      : null;
    const values = [];
    let where = "revoked_at IS NULL AND expires_at > now()";
    if (userId) {
      values.push(userId);
      where += ` AND user_id = $${values.length}`;
    }
    const { rows } = await query(
      `SELECT s.id, s.user_id, s.user_agent, host(s.ip_address) AS ip_address,
              s.created_at, s.expires_at,
              u.full_name, u.email
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE ${where}
       ORDER BY s.created_at DESC
       LIMIT 200`,
      values,
    );
    res.json({ items: rows });
  } catch (error) {
    next(error);
  }
}

export async function revokeSession(req, res, next) {
  const parsed = revokeSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const { rows } = await query(
      "UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id, user_id",
      [parsed.data.sessionId],
    );
    if (!rows[0]) return res.status(404).json({ error: "Session not found or already revoked" });
    await recordActivity(req, {
      action: "session.revoke",
      entityType: "session",
      entityId: rows[0].id,
      summary: `Revoked session ${rows[0].id}`,
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function revokeAllSessions(req, res, next) {
  const userId = typeof req.params.userId === "string" ? req.params.userId : null;
  if (!userId) return res.status(400).json({ error: "Invalid user ID" });
  try {
    const { rowCount } = await query(
      "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [userId],
    );
    await recordActivity(req, {
      action: "session.revoke_all",
      entityType: "user",
      entityId: userId,
      summary: `Revoked ${rowCount} active sessions`,
    });
    res.json({ revoked: rowCount });
  } catch (error) {
    next(error);
  }
}

function isSafeBackupName(name) {
  return /^4p-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}(?:-\d+Z)?\.sql(\.gz)?$/.test(name);
}

export async function createBackup(req, res, next) {
  try {
    await mkdir(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fileName = `4p-backup-${stamp}.sql`;
    const filePath = path.join(backupDir, fileName);
    const dbUrl = env.databaseUrl;
    if (!dbUrl) throw Object.assign(new Error("DATABASE_URL is not configured"), { status: 503 });
    await execFileAsync("pg_dump", ["--no-owner", "--no-privileges", "-f", filePath, dbUrl], { timeout: 120_000 });
    const info = await stat(filePath);
    await recordActivity(req, {
      action: "backup.create",
      entityType: "backup",
      summary: `Created backup ${fileName} (${info.size} bytes)`,
    });
    res.status(201).json({ item: { file: fileName, sizeBytes: info.size, createdAt: new Date().toISOString() } });
  } catch (error) {
    if (error.code === "ENOENT") {
      return next(Object.assign(new Error("pg_dump is not installed or not on PATH"), { status: 503 }));
    }
    next(error);
  }
}

export async function listBackups(_req, res, next) {
  try {
    await mkdir(backupDir, { recursive: true });
    const files = await readdir(backupDir);
    const items = [];
    for (const file of files) {
      if (!isSafeBackupName(file)) continue;
      const info = await stat(path.join(backupDir, file));
      items.push({ file, sizeBytes: info.size, createdAt: info.mtime.toISOString() });
    }
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ items });
  } catch (error) {
    next(error);
  }
}

export async function downloadBackup(req, res, next) {
  const name = typeof req.params.file === "string" ? req.params.file : "";
  if (!isSafeBackupName(name)) return res.status(400).json({ error: "Invalid backup file name" });
  try {
    const info = await stat(path.join(backupDir, name));
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    res.setHeader("Content-Length", info.size);
    createReadStream(path.join(backupDir, name)).pipe(res);
  } catch (error) {
    if (error.code === "ENOENT") return res.status(404).json({ error: "Backup file not found" });
    next(error);
  }
}

export async function deleteBackup(req, res, next) {
  const name = typeof req.params.file === "string" ? req.params.file : "";
  if (!isSafeBackupName(name)) return res.status(400).json({ error: "Invalid backup file name" });
  try {
    await unlink(path.join(backupDir, name));
    await recordActivity(req, {
      action: "backup.delete",
      entityType: "backup",
      summary: `Deleted backup ${name}`,
    });
    res.status(204).end();
  } catch (error) {
    if (error.code === "ENOENT") return res.status(404).json({ error: "Backup file not found" });
    next(error);
  }
}

const restoreBodySchema = z.object({ file: z.string().trim().min(1).max(200) }).strict();

export async function restoreBackup(req, res, next) {
  const parsed = restoreBodySchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  const name = parsed.data.file;
  if (!isSafeBackupName(name)) return res.status(400).json({ error: "Invalid backup file name" });
  try {
    const filePath = path.join(backupDir, name);
    await stat(filePath);
    const dbUrl = env.databaseUrl;
    if (!dbUrl) throw Object.assign(new Error("DATABASE_URL is not configured"), { status: 503 });
    await execFileAsync("psql", ["-v", "ON_ERROR_STOP=1", "-f", filePath, dbUrl], { timeout: 300_000 });
    await recordActivity(req, {
      action: "backup.restore",
      entityType: "backup",
      summary: `Restored database from ${name}`,
    });
    res.json({ restored: name });
  } catch (error) {
    if (error.code === "ENOENT") {
      return next(Object.assign(new Error("psql/pg_dump is not installed or not on PATH"), { status: 503 }));
    }
    next(error);
  }
}

export async function securitySettings(_req, res, next) {
  try {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const appConfig = JSON.parse(
      readFileSync(path.join(__dirname, "..", "..", "config", "app.config.json"), "utf-8"),
    );
    const { rows } = await query(
      `SELECT
         (SELECT COUNT(*)::int FROM users WHERE account_type = 'staff' AND is_active) AS active_staff,
         (SELECT COUNT(*)::int FROM users WHERE is_active) AS active_accounts,
         (SELECT COUNT(*)::int FROM sessions WHERE revoked_at IS NULL AND expires_at > now()) AS active_sessions,
         (SELECT COUNT(*)::int FROM login_history WHERE status = 'failed' AND created_at >= now() - interval '24 hours') AS failed_logins_24h,
         (SELECT COUNT(*)::int FROM login_history WHERE status = 'success' AND created_at >= now() - interval '24 hours') AS successful_logins_24h,
         (SELECT COUNT(*)::int FROM activity_log WHERE created_at >= now() - interval '24 hours') AS activities_24h`,
    );
    const settings = rows[0];
    res.json({
      settings: {
        ...settings,
        accessTokenTtlMinutes: Math.round((appConfig.auth?.accessTokenTtlSeconds || 900) / 60),
        refreshTokenTtlDays: appConfig.auth?.refreshTokenTtlDays || 30,
        bcryptCost: appConfig.auth?.bcryptCost || 12,
        passwordMinLength: appConfig.auth?.passwordMinLength || 8,
        storageDriver: env.storageDriver || "local",
        notifyEmailConfigured: Boolean(env.notifyEmail),
        emailConfigured: Boolean(env.email?.isConfigured),
      },
    });
  } catch (error) {
    next(error);
  }
}
