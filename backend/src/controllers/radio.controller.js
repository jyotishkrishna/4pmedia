// backend/src/controllers/radio.controller.js
// 4P Radio: public "now playing" plus the staff playlist and schedule settings.
import { z } from "zod";
import { query, withTransaction } from "../config/db.js";
import * as storage from "../services/storage/index.js";
import { recordActivity } from "../services/activityLog.service.js";
import {
  getOnAir, getRadioSettings, skipCurrentTrack, slotAt, toPublicOnAir,
} from "../services/radio.service.js";

const kinds = ["bhajan", "nepali", "hindi"];
const idSchema = z.string().uuid();
const optionalText = (max) => z.preprocess(
  (value) => (value === "" || value === null ? undefined : value),
  z.string().trim().max(max).optional(),
);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)");

const trackCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  artist: optionalText(200),
  kind: z.enum(kinds),
  duration_seconds: z.coerce.number().int().min(5).max(7200),
}).strict();

const trackUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  artist: optionalText(200).nullable(),
  kind: z.enum(kinds).optional(),
  is_active: z.boolean().optional(),
}).strict().refine((data) => Object.keys(data).length > 0, "Nothing to update");

const settingsSchema = z.object({
  is_enabled: z.boolean().optional(),
  bhajan_start: clock.optional(),
  bhajan_end: clock.optional(),
  nepali_share: z.coerce.number().int().min(0).max(100).optional(),
}).strict().refine((data) => Object.keys(data).length > 0, "Nothing to update");

function validationError(res, parsed) {
  return res.status(400).json({
    error: "Validation failed",
    details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

const TRACK_SELECT = `
  SELECT tracks.id, tracks.title, tracks.artist, tracks.kind, tracks.duration_seconds,
         tracks.is_active, tracks.play_count, tracks.last_played_at, tracks.created_at,
         files.public_url AS url, files.size_bytes, files.mime_type
  FROM radio_tracks AS tracks
  JOIN files ON files.id = tracks.file_id`;

/** GET /radio/now — public. What is on air, and how far into the song it is. */
export async function nowPlaying(_req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const settings = await getRadioSettings();
    if (!settings?.is_enabled) return res.json({ enabled: false, live: false });
    const now = new Date();
    const schedule = { bhajan_start: settings.bhajan_start, bhajan_end: settings.bhajan_end };
    const onAir = toPublicOnAir(await getOnAir(now), now);
    if (!onAir) return res.json({ enabled: true, live: false, reason: "empty_playlist", schedule });
    res.json({ enabled: true, live: true, server_time: now.toISOString(), schedule, ...onAir });
  } catch (error) {
    next(error);
  }
}

/** GET /radio/tracks — staff. Playlist, settings and what is on air. */
export async function listTracks(_req, res, next) {
  try {
    const now = new Date();
    const [tracks, settings, onAir] = await Promise.all([
      query(`${TRACK_SELECT} ORDER BY tracks.created_at DESC LIMIT 2000`),
      getRadioSettings(),
      getOnAir(now).catch(() => null),
    ]);
    const counts = Object.fromEntries(kinds.map((kind) => [kind, 0]));
    tracks.rows.forEach((track) => { if (track.is_active) counts[track.kind] += 1; });
    res.json({
      items: tracks.rows,
      counts,
      settings,
      current_slot: slotAt(now, settings),
      on_air: settings?.is_enabled ? toPublicOnAir(onAir, now) : null,
    });
  } catch (error) {
    next(error);
  }
}

/** POST /radio/tracks — staff. Multipart: file + title, artist, kind, duration_seconds. */
export async function createTrack(req, res, next) {
  if (!req.file) return res.status(400).json({ error: "Choose an audio file to upload" });
  const parsed = trackCreateSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  // Browsers label audio inconsistently; type it from the bytes instead.
  const detected = storage.detectAudioMime(req.file.buffer);
  if (!detected) {
    return res.status(415).json({ error: "Upload an MP3, M4A, AAC or OGG audio file" });
  }
  let saved;
  try {
    saved = await storage.saveFile("radio", { ...req.file, mimetype: detected });
    const track = await withTransaction(async (client) => {
      const file = await client.query(
        `INSERT INTO files (uploaded_by, module, driver, storage_key, public_url, mime_type, size_bytes)
         VALUES ($1, 'radio', $2, $3, $4, $5, $6) RETURNING id`,
        [req.user.id, saved.driver, saved.storageKey, saved.publicUrl, saved.mimeType, saved.sizeBytes],
      );
      const { rows } = await client.query(
        `INSERT INTO radio_tracks (title, artist, kind, file_id, duration_seconds, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [parsed.data.title, parsed.data.artist || null, parsed.data.kind, file.rows[0].id,
          parsed.data.duration_seconds, req.user.id],
      );
      return (await client.query(`${TRACK_SELECT} WHERE tracks.id = $1`, [rows[0].id])).rows[0];
    });
    await recordActivity(req, {
      action: "radio.track.create",
      entityType: "radio_track",
      entityId: track.id,
      summary: `Added "${track.title}" (${track.kind}) to 4P Radio`,
    });
    res.status(201).json({ item: track });
  } catch (error) {
    if (saved) {
      await storage.deleteFile(saved.storageKey).catch((cleanupError) => {
        console.error("[radio] Upload cleanup failed.", cleanupError);
      });
    }
    next(error);
  }
}

/** PATCH /radio/tracks/:id — staff. Rename, retag, or switch a song on/off. */
export async function updateTrack(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid song ID" });
  const parsed = trackUpdateSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  const entries = Object.entries(parsed.data);
  const sets = entries.map(([key], index) => `${key} = $${index + 2}`);
  try {
    const { rowCount } = await query(
      `UPDATE radio_tracks SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`,
      [id.data, ...entries.map(([, value]) => (value === undefined ? null : value))],
    );
    if (!rowCount) return res.status(404).json({ error: "Song not found" });
    const track = (await query(`${TRACK_SELECT} WHERE tracks.id = $1`, [id.data])).rows[0];
    await recordActivity(req, {
      action: "radio.track.update",
      entityType: "radio_track",
      entityId: track.id,
      summary: `Updated 4P Radio song "${track.title}"`,
    });
    res.json({ item: track });
  } catch (error) {
    next(error);
  }
}

/** DELETE /radio/tracks/:id — staff. Removes the song and its audio file. */
export async function deleteTrack(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid song ID" });
  try {
    const removed = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `DELETE FROM radio_tracks WHERE id = $1 RETURNING title, file_id`,
        [id.data],
      );
      if (!rows[0]) return null;
      const file = await client.query(
        "DELETE FROM files WHERE id = $1 RETURNING storage_key",
        [rows[0].file_id],
      );
      return { title: rows[0].title, storageKey: file.rows[0]?.storage_key };
    });
    if (!removed) return res.status(404).json({ error: "Song not found" });
    if (removed.storageKey) {
      await storage.deleteFile(removed.storageKey).catch((error) => {
        console.error("[radio] Audio file delete failed.", error);
      });
    }
    await recordActivity(req, {
      action: "radio.track.delete",
      entityType: "radio_track",
      entityId: id.data,
      summary: `Removed "${removed.title}" from 4P Radio`,
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

/** PUT /radio/settings — staff. Station switch, bhajan hours and Nepali share. */
export async function updateSettings(req, res, next) {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  const entries = Object.entries(parsed.data);
  const sets = entries.map(([key], index) => `${key} = $${index + 1}`);
  try {
    await query(
      `UPDATE radio_settings SET ${sets.join(", ")}, updated_at = now() WHERE id = 1`,
      entries.map(([, value]) => value),
    );
    const settings = await getRadioSettings();
    await recordActivity(req, {
      action: "radio.settings.update",
      entityType: "radio_settings",
      summary: `4P Radio settings: ${settings.is_enabled ? "on" : "off"}, bhajan ${settings.bhajan_start}-${settings.bhajan_end}, Nepali ${settings.nepali_share}%`,
    });
    res.json({ settings });
  } catch (error) {
    next(error);
  }
}

/** POST /radio/skip — staff. Moves straight to the next song. */
export async function skip(req, res, next) {
  try {
    await skipCurrentTrack();
    const now = new Date();
    const onAir = toPublicOnAir(await getOnAir(now), now);
    await recordActivity(req, {
      action: "radio.skip",
      entityType: "radio_settings",
      summary: "Skipped the current 4P Radio song",
    });
    res.json({ on_air: onAir });
  } catch (error) {
    next(error);
  }
}
