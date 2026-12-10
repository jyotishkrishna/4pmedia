// backend/src/services/youtube.service.js
// 4P TV: latest videos from the channel's public YouTube feed (no API key).
// The feed is fetched server-side (YouTube sends no CORS headers) and cached
// in memory so visitors never hit YouTube directly for the list.

export const DEFAULT_CHANNEL_ID = "UCEgrnPgxp4g6fCfwoUsC5ww"; // youtube.com/@4ptvmedia
const CACHE_TTL_MS = 15 * 60 * 1000;
const STALE_TTL_MS = 24 * 60 * 60 * 1000; // serve old list this long if YouTube is down
const FETCH_TIMEOUT_MS = 10_000;

const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;

let cache = null; // { channelId, at, videos }
let inflight = null;

export function channelId() {
  const configured = String(process.env.YOUTUBE_CHANNEL_ID || "").trim();
  return CHANNEL_ID.test(configured) ? configured : DEFAULT_CHANNEL_ID;
}

const decodeXml = (text) => text
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&amp;/g, "&");

const tag = (xml, name) => {
  const match = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return match ? decodeXml(match[1]).trim() : "";
};

/** Parse a YouTube Atom feed into plain video objects (newest first). */
export function parseFeed(xml) {
  const entries = String(xml || "").match(/<entry>[\s\S]*?<\/entry>/g) || [];
  return entries.map((entry) => {
    const id = tag(entry, "yt:videoId");
    if (!VIDEO_ID.test(id)) return null;
    const published = tag(entry, "published");
    const views = entry.match(/<media:statistics\s+views="(\d+)"/);
    return {
      id,
      title: tag(entry, "title") || tag(entry, "media:title"),
      description: tag(entry, "media:description").slice(0, 500),
      published_at: Number.isNaN(Date.parse(published)) ? null : new Date(published).toISOString(),
      views: views ? Number(views[1]) : null,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      is_short: /#shorts\b/i.test(entry),
    };
  }).filter(Boolean)
    .sort((a, b) => (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0));
}

async function fetchFeed(id) {
  const response = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/atom+xml, application/xml;q=0.9" },
  });
  if (!response.ok) throw new Error(`YouTube feed responded ${response.status}`);
  return parseFeed(await response.text());
}

/** Latest channel videos, cached. Falls back to a stale list when YouTube fails. */
export async function getChannelVideos({ fetcher = fetchFeed, now = Date.now() } = {}) {
  const id = channelId();
  if (cache && cache.channelId === id && now - cache.at < CACHE_TTL_MS) {
    return { channelId: id, videos: cache.videos, stale: false };
  }
  if (!inflight) {
    inflight = fetcher(id)
      .then((videos) => { cache = { channelId: id, at: Date.now(), videos }; return videos; })
      .finally(() => { inflight = null; });
  }
  try {
    return { channelId: id, videos: await inflight, stale: false };
  } catch (error) {
    if (cache && cache.channelId === id && now - cache.at < STALE_TTL_MS) {
      return { channelId: id, videos: cache.videos, stale: true };
    }
    throw error;
  }
}

export function resetYoutubeCache() {
  cache = null;
  inflight = null;
}
