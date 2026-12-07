import test from "node:test";
import assert from "node:assert/strict";
import {
  getLiveScores,
  normalizeCricketEvents,
  normalizeFootballFixtures,
} from "../src/services/liveScores.service.js";

test("live scores return an empty response without calling providers when disabled", async () => {
  assert.deepEqual(await getLiveScores({
    enabled: false,
    footballApiKey: "not-used",
    cricketApiKey: "not-used",
  }), {
    configuredSports: [],
    matches: [],
    unavailableSports: [],
    updatedAt: null,
    refreshIntervalSeconds: 900,
  });
});

test("football scores include active fixtures and omit completed fixtures", () => {
  const matches = normalizeFootballFixtures([
    {
      fixture: { id: 21, status: { short: "1H", elapsed: 34 } },
      league: { name: "Premier League" },
      teams: { home: { name: "Home FC" }, away: { name: "Away FC" } },
      goals: { home: 1, away: 0 },
    },
    {
      fixture: { id: 22, status: { short: "FT", elapsed: 90 } },
      teams: { home: { name: "Finished FC" }, away: { name: "Other FC" } },
      goals: { home: 2, away: 1 },
    },
  ]);

  assert.deepEqual(matches, [{
    id: "football-21",
    sport: "football",
    league: "Premier League",
    home: "Home FC",
    away: "Away FC",
    homeScore: 1,
    awayScore: 0,
    status: "34'",
  }]);
});

test("cricket scores include live events and omit finished events", () => {
  const matches = normalizeCricketEvents([
    {
      event_key: "31",
      event_live: "1",
      league_name: "Test Series",
      event_home_team: "Team A",
      event_away_team: "Team B",
      event_home_final_result: "124/3",
      event_away_final_result: "",
      event_status_info: "2nd innings",
    },
    {
      event_key: "32",
      event_live: "0",
      event_status: "Finished",
      event_home_team: "Team C",
      event_away_team: "Team D",
    },
  ]);

  assert.deepEqual(matches, [{
    id: "cricket-31",
    sport: "cricket",
    league: "Test Series",
    home: "Team A",
    away: "Team B",
    homeScore: "124/3",
    awayScore: null,
    status: "2nd innings",
  }]);
});
