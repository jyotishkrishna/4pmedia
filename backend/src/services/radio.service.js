// backend/src/services/radio.service.js
// 4P Radio scheduler. One "on air" row decides what every listener hears, so
// the station behaves like real radio: a listener who tunes in mid-song joins
// at the same point as everyone else.
//
// Rules (times are Nepal time, env.dbTimezone):
//   - Bhajan hours (default 05:00-08:00): bhajans only.
//   - Every other hour: a Nepali/Hindi mix where `nepali_share` percent of the
//     picks are Nepali songs (default 70%).
//   - Songs played recently are skipped while there are others to choose from.
//   - A song that starts inside a slot always plays to the end; the next pick
//     follows whichever slot is current at that moment.
import { query, withTransaction } from "../config/db.js";
import { env } from "../config/env.js";

// Keep this many recent songs out of rotation (capped by playlist size).
const RECENT_LIMIT = 15;

/** "HH:MM[:SS]" -> minutes after midnight. */
export function timeToMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ""));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Minutes after midnight for `date` in the station's time zone. */
export function localMinutes(date, timeZone = env.dbTimezone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const value = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return value("hour") * 60 + value("minute");
}

/** "bhajan" during the bhajan hours, otherwise "mix". Handles windows that cross midnight. */
export function slotAt(date, settings, timeZone = env.dbTimezone) {
  const start = timeToMinutes(settings?.bhajan_start);
  const end = timeToMinutes(settings?.bhajan_end);
  if (start === null || end === null || start === end) return "mix";
  const now = localMinutes(date, timeZone);
  const inside = start < end ? now >= start && now < end : now >= start || now < end;
  return inside ? "bhajan" : "mix";
}

/**
 * Chooses the next song. `tracks` are active songs ({ id, kind }).
 * Returns null only when there is nothing at all to play.
 */
export function pickNextTrack({ tracks, slot, nepaliShare = 70, recentIds = [], random = Math.random }) {
  const byKind = (kind) => tracks.filter((track) => track.kind === kind);
  const bhajans = byKind("bhajan");
  const nepali = byKind("nepali");
  const hindi = byKind("hindi");

  let pool;
  if (slot === "bhajan") {
    // Bhajan hours never fall silent: with no bhajans uploaded, Nepali songs fill in.
    pool = bhajans.length ? bhajans : nepali.length ? nepali : tracks;
  } else if (nepali.length && hindi.length) {
    pool = random() * 100 < nepaliShare ? nepali : hindi;
  } else {
    pool = nepali.length ? nepali : hindi.length ? hindi : tracks;
  }
  if (!pool.length) return null;

  // Skip recent songs, but never more than half the pool, so small playlists still rotate.
  const recentWindow = recentIds.slice(-Math.min(RECENT_LIMIT, Math.floor(pool.length / 2)));
  const fresh = pool.filter((track) => !recentWindow.includes(track.id));
  const candidates = fresh.length ? fresh : pool;
  return candidates[Math.floor(random() * candidates.length)] || candidates[0];
}

const ON_AIR_SQL = `
  SELECT on_air.play_id, on_air.started_at, on_air.slot, on_air.recent_track_ids,
         tracks.id AS track_id, tracks.title, tracks.artist, tracks.kind,
         tracks.duration_seconds, tracks.is_active, files.public_url
  FROM radio_on_air AS on_air
  LEFT JOIN radio_tracks AS tracks ON tracks.id = on_air.track_id
  LEFT JOIN files ON files.id = tracks.file_id
  WHERE on_air.id = 1`;

function stillPlaying(row, now) {
  return Boolean(row?.track_id && row.is_active && row.started_at && row.public_url
    && new Date(row.started_at).getTime() + row.duration_seconds * 1000 > now.getTime());
}

export async function getRadioSettings(client = { query }) {
  const { rows } = await client.query(
    `SELECT is_enabled, to_char(bhajan_start, 'HH24:MI') AS bhajan_start,
            to_char(bhajan_end, 'HH24:MI') AS bhajan_end, nepali_share, updated_at
     FROM radio_settings WHERE id = 1`,
  );
  return rows[0];
}

/**
 * The song on air at `now`, advancing to the next song when the current one
 * has finished (or was deactivated/deleted). Returns null when the playlist is empty.
 */
export async function getOnAir(now = new Date(), { random = Math.random } = {}) {
  // Fast path: no lock while a song is playing, which is almost every request.
  const current = (await query(ON_AIR_SQL)).rows[0];
  if (stillPlaying(current, now)) return current;

  return withTransaction(async (client) => {
    // Lock and re-check: another request may have advanced the station already.
    await client.query("SELECT id FROM radio_on_air WHERE id = 1 FOR UPDATE");
    const locked = (await client.query(ON_AIR_SQL)).rows[0];
    if (stillPlaying(locked, now)) return locked;

    const settings = await getRadioSettings(client);
    const { rows: tracks } = await client.query(
      `SELECT tracks.id, tracks.kind
       FROM radio_tracks AS tracks
       JOIN files ON files.id = tracks.file_id
       WHERE tracks.is_active AND files.public_url IS NOT NULL`,
    );
    const slot = slotAt(now, settings);
    const recentIds = locked?.recent_track_ids || [];
    const next = pickNextTrack({ tracks, slot, nepaliShare: settings.nepali_share, recentIds, random });
    if (!next) {
      await client.query(
        "UPDATE radio_on_air SET play_id = NULL, track_id = NULL, started_at = NULL, slot = NULL WHERE id = 1",
      );
      return null;
    }
    await client.query(
      `UPDATE radio_on_air
       SET play_id = gen_random_uuid(), track_id = $1, started_at = $2, slot = $3,
           recent_track_ids = (array_append(recent_track_ids, $1::uuid))[GREATEST(1, cardinality(recent_track_ids) + 2 - $4):]
       WHERE id = 1`,
      [next.id, now, slot, RECENT_LIMIT],
    );
    await client.query(
      "UPDATE radio_tracks SET play_count = play_count + 1, last_played_at = $2 WHERE id = $1",
      [next.id, now],
    );
    return (await client.query(ON_AIR_SQL)).rows[0];
  });
}

/** Ends the current song now, so the next request starts a new one. */
export async function skipCurrentTrack() {
  await query("UPDATE radio_on_air SET started_at = NULL WHERE id = 1");
}

/** Public, listener-facing view of what is on air. */
export function toPublicOnAir(row, now = new Date()) {
  if (!row) return null;
  const offset = Math.max(0, (now.getTime() - new Date(row.started_at).getTime()) / 1000);
  return {
    play_id: row.play_id,
    slot: row.slot,
    started_at: row.started_at,
    offset_seconds: Math.round(Math.min(offset, row.duration_seconds) * 10) / 10,
    remaining_seconds: Math.max(0, Math.round((row.duration_seconds - offset) * 10) / 10),
    track: {
      id: row.track_id,
      title: row.title,
      artist: row.artist,
      kind: row.kind,
      duration_seconds: row.duration_seconds,
      url: row.public_url,
    },
  };
}
