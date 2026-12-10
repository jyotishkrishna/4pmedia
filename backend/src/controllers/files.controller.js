// backend/src/controllers/files.controller.js
import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import * as storage from "../services/storage/index.js";
import { query } from "../config/db.js";
import { env } from "../config/env.js";
import { absolutePathFor } from "../services/storage/localDriver.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const storedFileNamePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,8})?$/i;

/** POST /api/v1/files/:module  (multipart, field name "file") */
export async function upload(req, res, next) {
  try {
    const moduleName = req.params.module;
    if (!req.file) return res.status(400).json({ error: "No file uploaded (expected field 'file')" });

    const cfg = storage.moduleConfig(moduleName); // throws 404 for unknown module
    const saved = await storage.saveFile(moduleName, req.file);

    let rows;
    try {
      ({ rows } = await query(
        `INSERT INTO files (uploaded_by, module, driver, storage_key, public_url, mime_type, size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [req.user?.id || null, moduleName, saved.driver, saved.storageKey, saved.publicUrl, saved.mimeType, saved.sizeBytes]
      ));
    } catch (dbError) {
      // Don't leave an orphaned (publicly reachable) file behind.
      await storage.deleteFile(saved.storageKey).catch((cleanupError) => {
        console.error("[files] Upload cleanup failed.", cleanupError);
      });
      throw dbError;
    }
    const file = rows[0];
    res.status(201).json({
      id: file.id,
      module: file.module,
      url: file.public_url,
      mimeType: file.mime_type,
      sizeBytes: file.size_bytes,
      visibility: cfg.visibility,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Parses a single "bytes=start-end" Range header against a file size.
 * Returns null to send the whole file (no header, or a form we do not serve,
 * such as multiple ranges), "unsatisfiable" for a range past the end, or
 * { start, end } (inclusive) otherwise.
 */
export function parseByteRange(header, size) {
  if (typeof header !== "string" || !header.startsWith("bytes=")) return null;
  const spec = header.slice(6).trim();
  if (spec.includes(",")) return null;
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || (match[1] === "" && match[2] === "")) return null;
  let start;
  let end;
  if (match[1] === "") {
    // Suffix form "bytes=-500": the last 500 bytes.
    const length = Number(match[2]);
    if (length === 0) return "unsatisfiable";
    start = Math.max(0, size - length);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

/** GET /files/:module/:filename — only meaningful for the local storage driver in dev. */
export async function serveLocal(req, res) {
  if (env.storageDriver !== "local") {
    return res.status(404).json({ error: "Local file serving is disabled (STORAGE_DRIVER is not 'local')" });
  }
  let cfg;
  try {
    cfg = storage.moduleConfig(req.params.module);
  } catch {
    return res.status(404).json({ error: "Unknown file module" });
  }
  if (cfg.visibility === "private") {
    return res.status(403).json({ error: "This file is private" });
  }
  // Stored names are always "<uuid><.ext>" (see localDriver.save); anything else
  // ("..", dot-files, encoded separators) is rejected before touching the disk.
  if (!storedFileNamePattern.test(req.params.filename)) {
    return res.status(400).json({ error: "Invalid file name" });
  }
  const storageKey = `${req.params.module}/${req.params.filename}`;
  const abs = absolutePathFor(storageKey);
  if (!existsSync(abs)) return res.status(404).json({ error: "File not found" });
  // Never let the browser guess: serve only known types, and force a download for
  // anything that is not plain image/video/audio (legacy files may carry any extension).
  const mimeType = storage.mimeForStoredFile(req.params.filename);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
  res.type(mimeType || "application/octet-stream");
  if (!mimeType || !/^(image|video|audio)\//.test(mimeType)) res.attachment(req.params.filename);
  // Byte ranges let audio/video start mid-file (a radio listener joining
  // part-way through a song) and seek without downloading everything.
  const size = statSync(abs).size;
  res.setHeader("Accept-Ranges", "bytes");
  const range = parseByteRange(req.headers.range, size);
  if (range === "unsatisfiable") {
    res.setHeader("Content-Range", `bytes */${size}`);
    return res.status(416).end();
  }
  if (range) {
    res.status(206);
    res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
    res.setHeader("Content-Length", String(range.end - range.start + 1));
  } else {
    res.setHeader("Content-Length", String(size));
  }
  if (req.method === "HEAD") return res.end();
  const stream = createReadStream(abs, range || undefined);
  stream.on("error", (error) => {
    if (res.headersSent) return res.destroy(error);
    res.status(404).json({ error: "File not found" });
  });
  stream.pipe(res);
}

export async function downloadNewsTipAttachment(req, res, next) {
  if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: "Invalid submission ID" });
  if (env.storageDriver !== "local") {
    return res.status(501).json({ error: "Private file downloads are not configured for this storage driver" });
  }
  try {
    const { rows } = await query(
      `SELECT files.storage_key, files.mime_type
       FROM contact_messages
       JOIN files ON files.id = contact_messages.attachment_file_id
       WHERE contact_messages.id = $1`,
      [req.params.id],
    );
    await streamStoredFile(rows[0], res, next);
  } catch (error) {
    next(error);
  }
}

export async function downloadJobApplicationCv(req, res, next) {
  if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: "Invalid submission ID" });
  if (env.storageDriver !== "local") {
    return res.status(501).json({ error: "Private file downloads are not configured for this storage driver" });
  }
  try {
    const { rows } = await query(
      `SELECT files.storage_key, files.mime_type
       FROM job_applications
       JOIN files ON files.id = job_applications.cv_file_id
       WHERE job_applications.id = $1`,
      [req.params.id],
    );
    await streamStoredFile(rows[0], res, next);
  } catch (error) {
    next(error);
  }
}

async function streamStoredFile(file, res, next) {
  if (!file) return res.status(404).json({ error: "Attachment not found" });
  const filename = path.basename(file.storage_key);
  res.type(file.mime_type);
  res.attachment(filename);
  const stream = createReadStream(absolutePathFor(file.storage_key));
  stream.on("error", (error) => {
    if (res.headersSent) return res.destroy(error);
    next(error);
  });
  stream.pipe(res);
}
