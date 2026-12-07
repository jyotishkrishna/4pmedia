import { env } from "../config/env.js";

const REFRESH_INTERVAL_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10 * 1000;
const LIVE_FOOTBALL_STATUSES = new Set([
  "1H", "HT", "2H", "ET", "P", "BT", "SUSP", "INT", "LIVE", "1P", "2P", "3P", "4P", "OT", "SHOOTOUT",
]);

let cache = null;
let refreshPromise = null;

function text(value, maxLength = 100) {
  return String(value ?? "").trim().slice(0, maxLength);
}

export function normalizeFootballFixtures(fixtures) {
  if (!Array.isArray(fixtures)) return [];
  return fixtures.flatMap((fixture) => {
    const status = text(fixture?.fixture?.status?.short, 12).toUpperCase();
    const home = text(fixture?.teams?.home?.name);
    const away = text(fixture?.teams?.away?.name);
    if (!fixture?.fixture?.id || !home || !away || !LIVE_FOOTBALL_STATUSES.has(status)) return [];
    return [{
      id: `football-${fixture.fixture.id}`,
      sport: "football",
      league: text(fixture.league?.name),
      home,
      away,
      homeScore: fixture.goals?.home ?? null,
      awayScore: fixture.goals?.away ?? null,
      status: text(fixture.fixture.status?.elapsed) ? `${fixture.fixture.status.elapsed}'` : "LIVE",
    }];
  });
}

function isCricketEventLive(event) {
  const live = text(event?.event_live).toLowerCase();
  if (live === "1" || live === "true") return true;
  const status = text(event?.event_status).toLowerCase();
  return /live|in progress|innings|stumps/u.test(status)
    && !/finished|complete|result/u.test(status);
}

export function normalizeCricketEvents(events) {
  if (!Array.isArray(events)) return [];
  return events.flatMap((event) => {
    const home = text(event?.event_home_team);
    const away = text(event?.event_away_team);
    if (!event?.event_key || !home || !away || !isCricketEventLive(event)) return [];
    return [{
      id: `cricket-${event.event_key}`,
      sport: "cricket",
      league: text(event.league_name),
      home,
      away,
      homeScore: text(event.event_home_final_result, 40) || null,
      awayScore: text(event.event_away_final_result, 40) || null,
      status: text(event.event_status_info || event.event_status, 80) || "LIVE",
    }];
  });
}

async function requestJson(url, options) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Live score provider returned HTTP ${response.status}`);
  return response.json();
}

async function fetchFootballScores(apiKey) {
  const payload = await requestJson("https://v3.football.api-sports.io/fixtures?live=all", {
    headers: { "x-apisports-key": apiKey },
  });
  if (!Array.isArray(payload?.response)) throw new Error("Football score provider returned an invalid response");
  if (payload.errors && Object.keys(payload.errors).length) {
    throw new Error("Football score provider reported an API error");
  }
  return normalizeFootballFixtures(payload.response);
}

async function fetchCricketScores(apiKey) {
  const url = new URL("https://apiv2.api-cricket.com/cricket/");
  const today = new Date();
  const day = 24 * 60 * 60 * 1000;
  url.searchParams.set("method", "get_events");
  url.searchParams.set("APIkey", apiKey);
  url.searchParams.set("date_start", new Date(today.getTime() - day).toISOString().slice(0, 10));
  url.searchParams.set("date_stop", new Date(today.getTime() + day).toISOString().slice(0, 10));
  const payload = await requestJson(url, {});
  if (String(payload?.success) !== "1" || !Array.isArray(payload?.result)) {
    throw new Error("Cricket score provider returned an invalid response");
  }
  return normalizeCricketEvents(payload.result);
}

export async function getLiveScores(config = env.liveScores) {
  if (!config.enabled) {
    return {
      configuredSports: [],
      matches: [],
      unavailableSports: [],
      updatedAt: null,
      refreshIntervalSeconds: REFRESH_INTERVAL_MS / 1000,
    };
  }

  const providers = [
    config.footballApiKey && {
      sport: "football",
      fetch: () => fetchFootballScores(config.footballApiKey),
    },
    config.cricketApiKey && {
      sport: "cricket",
      fetch: () => fetchCricketScores(config.cricketApiKey),
    },
  ].filter(Boolean);

  if (!providers.length) {
    return {
      configuredSports: [],
      matches: [],
      unavailableSports: [],
      updatedAt: null,
      refreshIntervalSeconds: REFRESH_INTERVAL_MS / 1000,
    };
  }

  const now = Date.now();
  if (cache && cache.expiresAt > now) {
    if (cache.error) throw new Error("Live score providers are temporarily unavailable");
    return cache.value;
  }
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const results = await Promise.all(providers.map(async (provider) => {
      try {
        return { sport: provider.sport, matches: await provider.fetch() };
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown provider error";
        console.error(`[4p-backend] ${provider.sport} live score refresh failed: ${detail.replace(/APIkey=[^&\s]*/giu, "APIkey=[redacted]")}`);
        return { sport: provider.sport, error };
      }
    }));
    const successful = results.filter((result) => !result.error);
    const unavailableSports = results.filter((result) => result.error).map((result) => result.sport);
    if (!successful.length) {
      cache = { expiresAt: Date.now() + REFRESH_INTERVAL_MS, error: true };
      throw new Error("All configured live score providers failed");
    }

    const value = {
      configuredSports: providers.map((provider) => provider.sport),
      matches: successful.flatMap((result) => result.matches),
      unavailableSports,
      updatedAt: new Date().toISOString(),
      refreshIntervalSeconds: REFRESH_INTERVAL_MS / 1000,
    };
    cache = { expiresAt: Date.now() + REFRESH_INTERVAL_MS, value };
    return value;
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}
