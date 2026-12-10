// backend/scripts/import-radio-songs.js
// Loads the free starter playlist (scripts/radio-free-songs.json) into 4P Radio.
// Every recording is public domain or Creative Commons (CC0 / BY / BY-SA) from
// Wikimedia Commons; the credit goes into the song's artist field.
//
//   npm run radio:import            import every song not already in the playlist
//   npm run radio:import -- --dry   list what would be imported
//
// Safe to run again: songs whose title is already in the playlist are skipped.
import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool, query, withTransaction } from "../src/config/db.js";
import * as storage from "../src/services/storage/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(path.join(__dirname, "radio-free-songs.json"), "utf8"));
const dryRun = process.argv.includes("--dry");
// Wikimedia asks automated clients to identify themselves.
const USER_AGENT = "4P-Radio-importer/1.0 (4P Media radio starter playlist)";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wikimedia's stable download link for a "File:" page URL. */
function downloadUrl(sourcePage) {
  const name = decodeURIComponent(new URL(sourcePage).pathname.split("/").pop()).replace(/^File:/, "");
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}`;
}

/**
 * Length of an Ogg Vorbis/Opus file in seconds, from the sample rate in the
 * first header and the granule position of the last page. Null if unreadable.
 */
export function oggDurationSeconds(buffer) {
  const vorbis = buffer.indexOf(Buffer.from("\x01vorbis", "latin1"));
  const opus = buffer.indexOf(Buffer.from("OpusHead", "latin1"));
  let rate;
  let preSkip = 0;
  if (vorbis !== -1 && (opus === -1 || vorbis < opus)) {
    rate = buffer.readUInt32LE(vorbis + 12);
  } else if (opus !== -1) {
    rate = 48000; // Opus granule positions always count 48 kHz samples
    preSkip = buffer.readUInt16LE(opus + 10);
  } else {
    return null;
  }
  const last = buffer.lastIndexOf(Buffer.from("OggS", "latin1"));
  if (last === -1 || !rate || last + 14 > buffer.length) return null;
  const granule = Number(buffer.readBigUInt64LE(last + 6));
  const seconds = (granule - preSkip) / rate;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

async function download(url) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, redirect: "follow" });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    if (response.status !== 429 && response.status < 500) throw new Error(`HTTP ${response.status}`);
    await sleep(5000 * attempt); // rate limited or server busy: back off
  }
  throw new Error("download failed after 3 attempts");
}

async function main() {
  const existing = new Set((await query("SELECT title FROM radio_tracks")).rows.map((row) => row.title));
  let imported = 0;
  let skipped = 0;
  const failed = [];

  for (const song of manifest.songs) {
    if (existing.has(song.title)) {
      skipped += 1;
      console.log(`skip     ${song.title} (already in the playlist)`);
      continue;
    }
    if (dryRun) {
      console.log(`would add ${song.kind.padEnd(6)} ${song.title} — ${song.artist}`);
      continue;
    }
    let saved;
    try {
      const buffer = await download(downloadUrl(song.source));
      const mimeType = storage.detectAudioMime(buffer);
      if (!mimeType) throw new Error("downloaded file is not a supported audio format");
      const measured = mimeType === "audio/ogg" ? oggDurationSeconds(buffer) : null;
      const duration = Math.round(measured || song.duration);
      if (!(duration >= 5 && duration <= 7200)) throw new Error(`unusable length (${duration}s)`);

      saved = await storage.saveFile("radio", {
        buffer, mimetype: mimeType, originalname: `${song.title}.ogg`, size: buffer.length,
      });
      await withTransaction(async (client) => {
        const file = await client.query(
          `INSERT INTO files (uploaded_by, module, driver, storage_key, public_url, mime_type, size_bytes)
           VALUES (NULL, 'radio', $1, $2, $3, $4, $5) RETURNING id`,
          [saved.driver, saved.storageKey, saved.publicUrl, saved.mimeType, saved.sizeBytes],
        );
        await client.query(
          `INSERT INTO radio_tracks (title, artist, kind, file_id, duration_seconds)
           VALUES ($1, $2, $3, $4, $5)`,
          [song.title, song.artist, song.kind, file.rows[0].id, duration],
        );
      });
      imported += 1;
      existing.add(song.title);
      console.log(`added    ${song.kind.padEnd(6)} ${song.title} (${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")}, ${(buffer.length / 1e6).toFixed(1)} MB)`);
    } catch (error) {
      if (saved) await storage.deleteFile(saved.storageKey).catch(() => {});
      failed.push(song.title);
      console.error(`FAILED   ${song.title}: ${error.message}`);
    }
    await sleep(1500); // be gentle with Wikimedia
  }

  console.log(`\nDone: ${imported} added, ${skipped} already there${failed.length ? `, ${failed.length} failed (${failed.join(", ")})` : ""}.`);
  if (failed.length) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
