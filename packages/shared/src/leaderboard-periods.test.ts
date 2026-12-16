import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  anonymousPlayerName,
  currentSeason,
  describeLeaderboardStanding,
  leaderboardWindow,
  minGroupAccasFor,
  minPlayerLegsFor,
} from "./leaderboard-periods";

describe("currentSeason", () => {
  it("picks the season containing the date", () => {
    assert.equal(currentSeason(new Date("2026-06-20T12:00:00Z")).id, "world-cup-2026");
    assert.equal(currentSeason(new Date("2026-12-16T12:00:00Z")).id, "2026-27");
  });

  it("falls back to the first season before any has started", () => {
    assert.equal(currentSeason(new Date("2025-01-01T00:00:00Z")).id, "world-cup-2026");
  });

  it("keeps the latest started season after the list runs out", () => {
    assert.equal(currentSeason(new Date("2030-01-01T00:00:00Z")).id, "2027-28");
  });
});

describe("leaderboardWindow", () => {
  const now = new Date("2026-12-16T12:00:00Z");

  it("covers the calendar month", () => {
    const w = leaderboardWindow("month", now);
    assert.equal(w.label, "December 2026");
    assert.equal(w.from?.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(w.to?.toISOString(), "2027-01-01T00:00:00.000Z");
  });

  it("covers the season and all time", () => {
    assert.equal(leaderboardWindow("season", now).label, "2026–27 Season");
    const all = leaderboardWindow("all", now);
    assert.equal(all.from, null);
    assert.equal(all.to, null);
  });
});

describe("leaderboard copy", () => {
  it("uses a lower bar for monthly boards", () => {
    assert.equal(minPlayerLegsFor("month"), 3);
    assert.equal(minPlayerLegsFor("season"), 5);
    assert.equal(minGroupAccasFor("month"), 2);
    assert.equal(minGroupAccasFor("all"), 3);
  });

  it("names hidden players and describes standing", () => {
    assert.equal(anonymousPlayerName(4), "Player #4");
    assert.equal(
      describeLeaderboardStanding({ playerRank: 3, legsNeeded: 0 }, 40),
      "You're #3 of 40 players"
    );
    assert.equal(
      describeLeaderboardStanding({ playerRank: null, legsNeeded: 1 }, 40),
      "1 more settled pick to make this board"
    );
  });
});
