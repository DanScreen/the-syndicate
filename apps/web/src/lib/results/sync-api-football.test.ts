import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { prisma } from "@tiki-acca/database";
import { dbMatchToResult } from "./match-store";
import { applyMatchConsensus, recordObservation } from "./observations";
import {
  apiFootballQuota,
  apiFootballRequestsLeft,
  type ApiFootballFixture,
} from "./providers/api-football";
import { isResultHeldForReview } from "./result-confirmation";
import {
  API_FOOTBALL_SCORE_RESERVE,
  availableDates,
  mappingDates,
  shouldCheckStats,
  shouldPollObservation,
  syncApiFootballResults,
} from "./sync-api-football";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const groupIds: string[] = [];
const userIds: string[] = [];
const matchIds: string[] = [];

// Far-future kickoff so the sync's time windows only see this test's data.
const kickoff = new Date("2031-06-05T18:45:00.000Z");
const fixtureId = 900_000_000 + Math.floor(Math.random() * 90_000_000);

function fixture(leagueId: number, id: number): ApiFootballFixture {
  // API-Football lists the tie the other way round (and says "Türkiye").
  return {
    fixture: { id, date: kickoff.toISOString(), status: { short: "FT" } },
    league: { id: leagueId },
    teams: { home: { id: 1, name: "Wales" }, away: { id: 2, name: "Türkiye" } },
    goals: { home: 1, away: 2 },
    score: { halftime: { home: 0, away: 1 }, fulltime: { home: 1, away: 2 } },
    statistics: [
      { team: { id: 1 }, statistics: [{ type: "Corner Kicks", value: 3 }] },
      { team: { id: 2 }, statistics: [{ type: "Corner Kicks", value: 8 }] },
    ],
  };
}

const realFetch = globalThis.fetch;
const realKey = process.env.API_FOOTBALL_KEY;
const requested: string[] = [];

/** What the mocked feed currently says; tests change it to move the match on. */
let feed: ApiFootballFixture[] = [];
let requestsLeft = 90;
let failDates = false;

/** The free plan's rules, as answered by the real API (HTTP 200 + errors). */
function freePlanError(params: URLSearchParams): string | null {
  if (params.has("ids")) return "Free plans do not have access to the Ids parameter.";
  if (params.has("season")) return "Free plans do not have access to this season.";
  if (failDates && params.has("date")) return "Free plans do not have access to this date.";
  return null;
}

before(() => {
  process.env.API_FOOTBALL_KEY = "test-dummy-key";
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input : input.url);
    requested.push(url.search);
    const plan = freePlanError(url.searchParams);
    if (plan) return new Response(JSON.stringify({ errors: { plan }, response: [] }));
    const date = url.searchParams.get("date");
    const response = date
      ? // Date lookups never carry statistics.
        feed
          .filter((f) => f.fixture.date.startsWith(date))
          .map(({ statistics: _statistics, ...f }) => f)
      : feed.filter((f) => String(f.fixture.id) === url.searchParams.get("id"));
    return new Response(JSON.stringify({ errors: [], response }), {
      headers: { "x-ratelimit-requests-remaining": String(requestsLeft) },
    });
  }) as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.API_FOOTBALL_KEY;
  else process.env.API_FOOTBALL_KEY = realKey;
  await prisma.group.deleteMany({ where: { id: { in: groupIds } } });
  await prisma.match.deleteMany({ where: { id: { in: matchIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

async function createMatchWithLockedLeg({
  kickoff: at = kickoff,
  marketType = "corners_over_under_95",
}: { kickoff?: Date; marketType?: string } = {}) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const match = await prisma.match.create({
    data: { competitionId: "nations-league", kickoff: at, homeTeam: "Turkey", awayTeam: "Wales" },
  });
  matchIds.push(match.id);
  const user = await prisma.user.create({
    data: {
      firstName: "Sync",
      lastName: "Tester",
      name: "Sync Tester",
      email: `af-sync-${suffix}@example.test`,
      passwordHash: "not-a-real-hash",
    },
  });
  userIds.push(user.id);
  const group = await prisma.group.create({
    data: {
      name: `AF sync test ${suffix}`,
      inviteCode: Math.random().toString(36).slice(2, 12),
      ownerId: user.id,
      members: { create: { userId: user.id, role: "owner" } },
      rounds: {
        create: {
          status: "locked",
          betNumber: 1,
          lockedAt: new Date(),
          legs: {
            create: {
              userId: user.id,
              fixtureId: `evt-af-${suffix}`,
              competitionId: "nations-league",
              matchId: match.id,
              homeTeam: "Turkey",
              awayTeam: "Wales",
              competition: "UEFA Nations League",
              kickoff: at,
              marketType,
              marketLabel: "Total Corners O/U 9.5",
              selectionId: "over",
              selectionLabel: "Over 9.5",
              odds: 1.9,
              bookmakerId: "williamhill",
              bookmakerName: "William Hill",
            },
          },
        },
      },
    },
  });
  groupIds.push(group.id);
  return match;
}

describe("API-Football sync (mocked feed)", () => {
  it("maps a reversed, aliased fixture and settles from a single source", async () => {
    // Same teams in a friendly at the same time: must be filtered by league.
    feed = [fixture(5, fixtureId), fixture(10, fixtureId + 1)];
    const match = await createMatchWithLockedLeg();
    const now = new Date(kickoff.getTime() + 2.5 * HOUR);

    const summary = await syncApiFootballResults(now);
    assert.deepEqual(summary.errors, []);
    assert.equal(summary.mapped, 1);
    assert.equal(summary.statsChecked, 1);
    assert.equal(summary.quotaRemaining, 90);
    // One lookup for the day's scores, one for this match's corners.
    assert.deepEqual(requested, ["?date=2031-06-05", `?id=${fixtureId}`]);

    const obs = await prisma.matchObservation.findUniqueOrThrow({
      where: { matchId_provider: { matchId: match.id, provider: "api_football" } },
    });
    assert.equal(obs.externalId, String(fixtureId));
    assert.equal(obs.reversed, true);

    const synced = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.equal(synced.status, "FINISHED");
    // Oriented to our Match (Turkey home), not the provider's listing.
    assert.deepEqual([synced.homeGoals, synced.awayGoals], [2, 1]);
    assert.deepEqual([synced.homeGoalsHt, synced.awayGoalsHt], [1, 0]);
    assert.deepEqual((synced.stats as { corners: unknown }).corners, { home: 8, away: 3 });
    assert.equal(synced.resultSource, "single");
    assert.ok(synced.statsStableSince);

    // Corners only reach settlement once the result and stats have both settled.
    assert.equal(dbMatchToResult(synced, now)?.stats?.corners, undefined);
    const later = dbMatchToResult(synced, new Date(now.getTime() + 3 * HOUR));
    assert.deepEqual(later?.stats?.corners, { home: 8, away: 3 });

    // A second run straight away doesn't re-map, re-poll or re-check corners.
    const again = await syncApiFootballResults(new Date(now.getTime() + 60_000));
    assert.equal(again.mapped, 0);
    assert.equal(again.polled, 0);
    assert.equal(again.requests, 0);

    // A later score refresh has no statistics, and must not wipe the corners.
    const refresh = await syncApiFootballResults(new Date(now.getTime() + 10 * MINUTE));
    assert.deepEqual([refresh.polled, refresh.requests], [1, 1]);
    const kept = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.deepEqual((kept.stats as { corners: unknown }).corners, { home: 8, away: 3 });
    assert.deepEqual(kept.statsStableSince, synced.statsStableSince);

    // Corners are re-read once before they settle; a correction restarts the wait.
    feed[0]!.statistics![1]!.statistics[0]!.value = 9;
    const recheckAt = new Date(now.getTime() + 1.9 * HOUR);
    assert.equal((await syncApiFootballResults(recheckAt)).statsChecked, 1);
    const corrected = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.deepEqual((corrected.stats as { corners: unknown }).corners, { home: 9, away: 3 });
    assert.deepEqual(corrected.statsStableSince, recheckAt);
  });

  it("holds a conflicting second source for review until an admin locks", async () => {
    const match = await createMatchWithLockedLeg();
    const now = new Date(kickoff.getTime() + 2.5 * HOUR);
    // The feed's only fixture is already claimed by the first test's Match, so
    // record API-Football's reading directly.
    await recordObservation({
      matchId: match.id,
      provider: "api_football",
      externalId: `af-test-${match.id}`,
      reversed: false,
      reading: {
        status: "FINISHED",
        homeGoals90: 2,
        awayGoals90: 1,
        homeGoalsEnd: 2,
        awayGoalsEnd: 1,
        homeGoalsHt: 1,
        awayGoalsHt: 0,
        extraTime: false,
        stats: { corners: { home: 8, away: 3 } },
      },
      now,
    });
    assert.equal((await applyMatchConsensus(match.id, now)).kind, "single");

    const reading = {
      status: "FINISHED",
      homeGoals90: 2,
      awayGoals90: 2,
      homeGoalsEnd: 2,
      awayGoalsEnd: 2,
      homeGoalsHt: 1,
      awayGoalsHt: 0,
      extraTime: false,
      stats: null,
    };
    const { changed } = await recordObservation({
      matchId: match.id,
      provider: "football_data",
      externalId: `fd-test-${fixtureId}-${match.id}`,
      reversed: false,
      reading,
      now,
    });
    assert.equal(changed, true);
    const applied = await applyMatchConsensus(match.id, now);
    assert.equal(applied.kind, "conflict");

    const held = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.deepEqual([held.homeGoals, held.awayGoals], [2, 1], "canonical score untouched");
    assert.equal(isResultHeldForReview(held), true);
    assert.equal(dbMatchToResult(held, new Date(now.getTime() + 3 * HOUR))?.stats?.corners, undefined);

    await prisma.match.update({ where: { id: match.id }, data: { scoreLocked: true } });
    assert.equal((await applyMatchConsensus(match.id, now)).kind, "locked");
    const locked = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.equal(isResultHeldForReview(locked), false);
  });
});

describe("API-Football sync on the free plan (mocked feed)", () => {
  // Each test gets its own day, so one test's matches never make another's due.
  function played(id: number, at: Date, short: string, home: number, away: number) {
    const f = fixture(5, id);
    f.fixture = { id, date: at.toISOString(), status: { short } };
    f.goals = { home, away };
    f.score = { halftime: { home, away }, fulltime: { home: null, away: null } };
    if (short === "FT") f.score.fulltime = { home, away };
    return f;
  }

  it("follows a match from kickoff to full time without per-fixture lookups", async () => {
    const at = new Date("2031-07-05T14:00:00.000Z");
    const id = fixtureId + 10;
    const match = await createMatchWithLockedLeg({ kickoff: at, marketType: "both_teams_score" });
    feed = [played(id, at, "NS", 0, 0)];
    requested.length = 0;

    const linked = await syncApiFootballResults(new Date(at.getTime() - 5 * HOUR));
    assert.equal(linked.mapped, 1);

    feed = [played(id, at, "2H", 1, 1)];
    await syncApiFootballResults(new Date(at.getTime() + 105 * MINUTE));
    const live = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.deepEqual([live.status, live.homeGoals, live.awayGoals], ["IN_PLAY", 1, 1]);

    feed = [played(id, at, "FT", 1, 2)];
    const done = await syncApiFootballResults(new Date(at.getTime() + 115 * MINUTE));
    assert.deepEqual(done.errors, []);
    assert.deepEqual(done.scoreChangedMatchIds, [match.id]);
    const finished = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.deepEqual(
      [finished.status, finished.homeGoals, finished.awayGoals],
      ["FINISHED", 2, 1]
    );
    assert.deepEqual(requested, Array(3).fill("?date=2031-07-05"));
  });

  it("asks for a fixture directly once it moves to another day", async () => {
    const at = new Date("2031-07-12T14:00:00.000Z");
    const id = fixtureId + 20;
    const match = await createMatchWithLockedLeg({ kickoff: at, marketType: "both_teams_score" });
    feed = [played(id, at, "NS", 0, 0)];
    await syncApiFootballResults(new Date(at.getTime() - 5 * HOUR));

    feed = [played(id, new Date("2031-07-20T14:00:00.000Z"), "PST", 0, 0)];
    requested.length = 0;
    await syncApiFootballResults(at);
    assert.deepEqual(requested, ["?date=2031-07-12", `?id=${id}`]);
    const moved = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.equal(moved.status, "POSTPONED");
  });

  it("doesn't look up a fixture the feed has dropped on every run", async () => {
    const at = new Date("2031-07-15T14:00:00.000Z");
    await createMatchWithLockedLeg({ kickoff: at, marketType: "both_teams_score" });
    feed = [played(fixtureId + 25, at, "NS", 0, 0)];
    await syncApiFootballResults(new Date(at.getTime() - 5 * HOUR));

    feed = [];
    assert.equal((await syncApiFootballResults(at)).requests, 2);
    const next = await syncApiFootballResults(new Date(at.getTime() + 5 * MINUTE));
    assert.equal(next.requests, 0);
  });

  it("retries on the next run when a date lookup fails", async () => {
    const at = new Date("2031-07-19T14:00:00.000Z");
    const match = await createMatchWithLockedLeg({ kickoff: at, marketType: "both_teams_score" });
    feed = [played(fixtureId + 30, at, "NS", 0, 0)];
    const now = new Date(at.getTime() - HOUR);

    failDates = true;
    const failed = await syncApiFootballResults(now);
    failDates = false;
    assert.equal(failed.errors.length, 1);
    assert.equal(failed.mapped, 0);
    const untouched = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
    assert.equal(untouched.apiFootballCheckedAt, null);

    const retried = await syncApiFootballResults(new Date(now.getTime() + 5 * MINUTE));
    assert.equal(retried.mapped, 1);
  });

  it("never asks for dates the free plan refuses", async () => {
    const at = new Date("2031-07-26T14:00:00.000Z");
    await createMatchWithLockedLeg({ kickoff: at, marketType: "both_teams_score" });
    feed = [played(fixtureId + 40, at, "NS", 0, 0)];
    const early = await syncApiFootballResults(new Date("2031-07-24T20:00:00.000Z"));
    assert.equal(early.requests, 0);
    const dayBefore = await syncApiFootballResults(new Date("2031-07-25T00:05:00.000Z"));
    assert.equal(dayBefore.mapped, 1);
  });

  it("stops corners lookups when the day's requests run low", async () => {
    const at = new Date("2031-08-02T14:00:00.000Z");
    await createMatchWithLockedLeg({ kickoff: at });
    feed = [{ ...played(fixtureId + 50, at, "FT", 1, 2) }];
    const now = new Date(at.getTime() + 2 * HOUR);

    requestsLeft = API_FOOTBALL_SCORE_RESERVE;
    const low = await syncApiFootballResults(now);
    assert.deepEqual([low.mapped, low.statsChecked], [1, 0]);

    requestsLeft = 90;
    apiFootballQuota.remaining = 90;
    const topped = await syncApiFootballResults(new Date(now.getTime() + 5 * MINUTE));
    assert.equal(topped.statsChecked, 1);
  });
});

describe("API-Football request budget", () => {
  it("ignores a quota seen before the midnight reset", () => {
    const saved = { ...apiFootballQuota };
    Object.assign(apiFootballQuota, { remaining: 3, seenAt: new Date("2031-06-05T23:55:00Z") });
    assert.equal(apiFootballRequestsLeft(new Date("2031-06-05T23:59:00Z")), 3);
    assert.equal(apiFootballRequestsLeft(new Date("2031-06-06T00:01:00Z")), null);
    Object.assign(apiFootballQuota, saved);
  });

  it("covers a packed Saturday's scores in well under 100 requests", () => {
    const day = Date.parse("2031-06-07T00:00:00Z");
    // Kickoffs every half hour, 11:30 to 20:00 UTC: worse than a real Saturday.
    const matches = Array.from({ length: 18 }, (_, i) => ({
      kickoff: new Date(day + 11.5 * HOUR + i * 30 * MINUTE),
      finishedAt: null as Date | null,
      obs: { status: "SCHEDULED", observedAt: new Date(day) },
    }));
    let requests = 0;
    for (let t = day; t < day + 24 * HOUR; t += 5 * MINUTE) {
      const now = new Date(t);
      if (!matches.some((m) => shouldPollObservation(m.obs, m, now))) continue;
      requests++;
      for (const m of matches) {
        const since = t - m.kickoff.getTime();
        const over = since >= 115 * MINUTE;
        m.obs = {
          status: over ? "FINISHED" : since >= 0 ? "IN_PLAY" : "SCHEDULED",
          observedAt: now,
        };
        if (over) m.finishedAt ??= now;
      }
    }
assert.ok(requests <= 75, `${requests} requests`);
  });
});

describe("API-Football polling cadence", () => {
  const match = { kickoff, finishedAt: null };

  const ago = (now: Date, minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  const afterKickoff = (minutes: number) => new Date(kickoff.getTime() + minutes * MINUTE);

  it("checks once around kickoff, then half-hourly until the match could be over", () => {
    const early = afterKickoff(-60);
    const linked = { status: "SCHEDULED", observedAt: ago(kickoff, 300) };
    assert.equal(shouldPollObservation(linked, match, early), false);
    assert.equal(shouldPollObservation(linked, match, afterKickoff(-10)), true);
    const now = afterKickoff(60);
    assert.equal(
      shouldPollObservation({ status: "IN_PLAY", observedAt: ago(now, 15) }, match, now),
      false
    );
    assert.equal(
      shouldPollObservation({ status: "IN_PLAY", observedAt: ago(now, 30) }, match, now),
      true
    );
  });

  it("checks every 10 minutes around full time, but not for a match that never started", () => {
    const now = afterKickoff(110);
    const observedAt = ago(now, 10);
    assert.equal(shouldPollObservation({ status: "IN_PLAY", observedAt }, match, now), true);
    assert.equal(shouldPollObservation({ status: "SCHEDULED", observedAt }, match, now), false);
  });

  it("re-reads a finished score before it settles, then eases off for a day", () => {
    const finishedAt = afterKickoff(120);
    const m = { kickoff, finishedAt };
    const due = (minutesAfter: number, observedAgo: number) => {
      const now = new Date(finishedAt.getTime() + minutesAfter * MINUTE);
      return shouldPollObservation({ status: "FINISHED", observedAt: ago(now, observedAgo) }, m, now);
    };
    assert.equal(due(5, 5), false);
    assert.equal(due(10, 10), true);
    assert.equal(due(60, 30), false);
    assert.equal(due(90, 60), true);
    assert.equal(due(10 * 60, 60), false);
    assert.equal(due(10 * 60, 6 * 60), true);
    assert.equal(due(25 * 60, 12 * 60), false);
  });

  it("retries missing corners hourly, for six hours", () => {
    const finishedAt = afterKickoff(120);
    const m = { finishedAt, statsStableSince: null };
    const due = (minutesAfter: number, checkedAgo: number | null) => {
      const now = new Date(finishedAt.getTime() + minutesAfter * MINUTE);
      const statsCheckedAt = checkedAgo === null ? null : ago(now, checkedAgo);
      return shouldCheckStats({ stats: null, statsCheckedAt, observedAt: now }, m, now);
    };
    assert.equal(due(0, null), true);
    assert.equal(due(30, 30), false);
    assert.equal(due(60, 60), true);
    assert.equal(due(7 * 60, 60), false);
  });

  it("only asks for yesterday, today and tomorrow", () => {
    assert.deepEqual(availableDates(new Date("2031-06-01T23:59:00Z")), [
      "2031-05-31",
      "2031-06-01",
      "2031-06-02",
    ]);
  });

  it("looks up the neighbouring UTC dates for late kickoffs", () => {
    assert.deepEqual(mappingDates(new Date("2031-06-05T23:00:00Z")), ["2031-06-05", "2031-06-06"]);
    assert.deepEqual(mappingDates(new Date("2031-06-05T01:00:00Z")), ["2031-06-05", "2031-06-04"]);
    assert.deepEqual(mappingDates(new Date("2031-06-05T12:00:00Z")), ["2031-06-05"]);
  });
});
