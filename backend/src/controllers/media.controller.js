import { z } from "zod";
import { query, withTransaction } from "../config/db.js";
import * as storage from "../services/storage/index.js";
import { recordActivity } from "../services/activityLog.service.js";
import { findFileReferences } from "../services/fileReferences.service.js";
const { deleteFile, saveFile } = storage;

const listSchema = z.object({
  query: z.string().trim().max(200).optional(),
  module: z.enum(["news", "jobs", "buysell", "directory", "ads", "avatars", "media", "radio"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const idSchema = z.string().uuid();
// Single source of truth: the "media" module allow-list/size in app.config.json.
const allowedMimeTypes = new Set(storage.moduleConfig("media").allowedMime);
const maxMediaBytes = storage.maxUploadBytes("media");

function validationError(res, parsed) {
  return res.status(400).json({
    error: "Validation failed",
    details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

function parseId(id, res) {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid file ID" });
    return null;
  }
  return parsed.data;
}

export async function list(req, res, next) {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) return validationError(res, parsed);
  const { query: search, module, page, limit } = parsed.data;
  const values = [];
  const conditions = ["module <> 'submissions'"];
  if (module) {
    values.push(module);
    conditions.push(`module = $${values.length}`);
  }
  if (search) {
    values.push(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
    conditions.push(`storage_key ILIKE $${values.length} ESCAPE '\\'`);
  }
  const where = `WHERE ${conditions.join(" AND ")}`;
  try {
    const pageValues = [...values, limit, (page - 1) * limit];
    // Independent reads — run them concurrently.
    const [count, files, storage] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total FROM files ${where}`, values),
      query(
        `SELECT id, module, driver, storage_key, public_url, mime_type, size_bytes, created_at
         FROM files ${where}
         ORDER BY created_at DESC, id DESC LIMIT $${pageValues.length - 1} OFFSET $${pageValues.length}`,
        pageValues,
      ),
      query(
        `SELECT COUNT(*)::int AS file_count, COALESCE(SUM(size_bytes), 0)::bigint AS bytes_used
         FROM files WHERE module <> 'submissions'`,
      ),
    ]);
    res.json({
      items: files.rows,
      pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) },
      storage: storage.rows[0],
    });
  } catch (error) {
    next(error);
  }
}

export function validateMediaUpload(req, res, next) {
  if (!req.file) return res.status(400).json({ error: "Choose a file to upload" });
  if (!allowedMimeTypes.has(req.file.mimetype)) {
    return res.status(415).json({ error: "Unsupported media file type" });
  }
  if (req.file.size > maxMediaBytes) {
    return res.status(413).json({ error: "Media files must not exceed 25MB" });
  }
  next();
}

export async function upload(req, res, next) {
  let saved;
  try {
    saved = await saveFile("media", req.file);
    const { rows } = await query(
      `INSERT INTO files (uploaded_by, module, driver, storage_key, public_url, mime_type, size_bytes)
       VALUES ($1, 'media', $2, $3, $4, $5, $6) RETURNING *`,
      [req.user.id, saved.driver, saved.storageKey, saved.publicUrl, saved.mimeType, saved.sizeBytes],
    );
    await recordActivity(req, {
      action: "media.upload",
      entityType: "file",
      entityId: rows[0].id,
      summary: `Uploaded media ${saved.storageKey}`,
    });
    res.status(201).json({ item: rows[0] });
  } catch (error) {
    if (saved) {
      try {
        await deleteFile(saved.storageKey);
      } catch (cleanupError) {
        console.error("[media] Upload cleanup failed.", cleanupError);
      }
    }
    next(error);
  }
}

export async function replace(req, res, next) {
  const id = parseId(req.params.id, res);
  if (!id) return;
  let saved;
  let persisted = false;
  try {
    const currentResult = await query(
      "SELECT * FROM files WHERE id = $1 AND module <> 'submissions'",
      [id],
    );
    const current = currentResult.rows[0];
    if (!current) return res.status(404).json({ error: "Media file not found" });
    const currentConfig = storage.moduleConfig(current.module);
    const destinationModule = currentConfig.allowedMime?.includes(req.file.mimetype)
      ? current.module
      : "media";
    saved = await saveFile(destinationModule, req.file);
    const updated = await withTransaction(async (client) => {
      const fileResult = await client.query(
        `UPDATE files
         SET module = $2, driver = $3, storage_key = $4, public_url = $5, mime_type = $6, size_bytes = $7
         WHERE id = $1 RETURNING *`,
        [id, destinationModule, saved.driver, saved.storageKey, saved.publicUrl, saved.mimeType, saved.sizeBytes],
      );
      if (current.module === "ads") {
        await client.query(
          "UPDATE ad_campaigns SET banner_url = $2 WHERE banner_file_id = $1",
          [id, saved.publicUrl],
        );
      }
      return fileResult.rows[0];
    });
    persisted = true;
    await recordActivity(req, {
      action: "media.replace",
      entityType: "file",
      entityId: id,
      summary: `Replaced media file (new key: ${saved.storageKey})`,
    });
    try {
      await deleteFile(current.storage_key);
    } catch (cleanupError) {
      console.error("[media] Replaced file cleanup failed.", cleanupError);
    }
    res.json({ item: updated });
  } catch (error) {
    if (saved && !persisted) {
      try {
        await deleteFile(saved.storageKey);
      } catch (cleanupError) {
        console.error("[media] Replacement cleanup failed.", cleanupError);
      }
    }
    next(error);
  }
}

export async function remove(req, res, next) {
  const id = parseId(req.params.id, res);
  if (!id) return;
  try {
    const result = await query(
      "SELECT * FROM files WHERE id = $1 AND module <> 'submissions'",
      [id],
    );
    const file = result.rows[0];
    if (!file) return res.status(404).json({ error: "Media file not found" });
    // Refuse to break live content unless the editor explicitly forces it.
    // The route already requires media.manage (the delete permission).
    const force = req.query.force === "true";
    if (!force) {
      const references = await findFileReferences({ storageKey: file.storage_key, fileId: file.id });
      if (references.length) {
        return res.status(409).json({
          error: `This file is still used by ${references.join(", ")}. Remove it there first, or delete with ?force=true.`,
          references,
        });
      }
    }
    // Commit the metadata change first; only then remove the bytes, so a failed
    // transaction never leaves a DB row pointing at a deleted file.
    await withTransaction(async (client) => {
      await client.query("UPDATE ad_campaigns SET banner_url = NULL WHERE banner_file_id = $1", [id]);
      await client.query("DELETE FROM files WHERE id = $1", [id]);
    });
    try {
      await deleteFile(file.storage_key);
    } catch (cleanupError) {
      console.error("[media] Deleted file cleanup failed.", cleanupError);
    }
    await recordActivity(req, {
      action: "media.delete",
      entityType: "file",
      entityId: id,
      summary: `Deleted media file ${file.storage_key}${force ? " (forced)" : ""}`,
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}
