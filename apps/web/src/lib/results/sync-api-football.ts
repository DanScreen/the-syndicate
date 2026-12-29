import {
  isLegOrientationDirect,
  isLegOrientationReversed,
} from "@/lib/results/football-data";
import type { ObservedStats } from "@/lib/results/consensus";
import { isTerminalMatchStatus } from "@/lib/results/result-confirmation";
import { mapFixture, MAPPING_KICKOFF_WINDOW_MS } from "@/lib/results/map-fixture";
import { applyMatchConsensus, recordObservation } from "@/lib/results/observations";
import {
  apiFootballQuota,
  apiFootballReading,
  apiFootballRequestsLeft,
  fetchApiFootballFixturesByDate,
  fetchApiFootballFixtureById,
  type ApiFootballFixture,
} from "@/lib/results/providers/api-football";
import { getCompetitionsNeedingResults } from "@/lib/results/sync-matches";
import { loadAliasLookup, recordLearnedAlias } from "@/lib/results/team-alias-store";
import { prisma } from "@tiki-acca/database";
import type { MatchObservation } from "@prisma/client";
import { STATS_CONFIRMATION_MS } from "@tiki-acca/shared";

const PROVIDER = "api_football";
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Retry an unmapped match every 3 hours; each retry costs a date lookup. */
export const API_FOOTBALL_MAPPING_RETRY_MS = 3 * HOUR_MS;

/** Start checking for full time once a match could be over. */
const FULL_TIME_CHECK_MS = 105 * MINUTE_MS;
/** The cron runs every 5 minutes, a few seconds either way. */
const CRON_JITTER_MS = MINUTE_MS;

/** Corners aren't in date lookups, so they cost one request per match. */
const STATS_LOOKUPS_PER_RUN = 5;
/** Keep this many of the day's requests for scores, which every pick needs. */
export const API_FOOTBALL_SCORE_RESERVE = 20;
/** Re-read corners just before they settle, so a correction restarts the wait. */
const STATS_RECHECK_MS = STATS_CONFIRMATION_MS - 10 * MINUTE_MS;
const STATS_MISSING_RETRY_MS = HOUR_MS;
const STATS_MISSING_WINDOW_MS = 6 * HOUR_MS;

export type ApiFootballSyncResult = {
  mapped: number;
  unmapped: number;
  ambiguous: number;
  polled: number;
  /** Single-fixture lookups made for corners. */
  statsChecked: number;
  requests: number;
  scoreChangedMatchIds: string[];
  quotaRemaining: number | null;
  errors: string[];
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function utcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** UTC dates to search: kickoff day, plus the neighbour when within the window of midnight. */
export function mappingDates(kickoff: Date): string[] {
  const dates = new Set([utcDate(kickoff)]);
  dates.add(utcDate(new Date(kickoff.getTime() - MAPPING_KICKOFF_WINDOW_MS)));
  dates.add(utcDate(new Date(kickoff.getTime() + MAPPING_KICKOFF_WINDOW_MS)));
  return [...dates];
}

/** UTC dates the free plan will serve: yesterday, today and tomorrow. */
export function availableDates(now: Date): string[] {
  return [-DAY_MS, 0, DAY_MS].map((offset) => utcDate(new Date(now.getTime() + offset)));
}

/**
 * How often a match needs a fresh score right now; null = not at all.
 * Any match on a date refreshes every match on it, so these overlap cheaply.
 */
export function pollIntervalMs(
  obs: { status: string; observedAt: Date },
  match: { kickoff: Date; finishedAt: Date | null },
  now: Date
): number | null {
  if (!isTerminalMatchStatus(obs.status)) {
    const sinceKickoff = now.getTime() - match.kickoff.getTime();
    if (sinceKickoff < -10 * MINUTE_MS) return null;
    // Long overdue: called off, or the feed was down. Keep an occasional eye on it.
    if (sinceKickoff > 12 * HOUR_MS) return 6 * HOUR_MS;
    if (sinceKickoff > 4 * HOUR_MS) return HOUR_MS;
    const couldBeOver = sinceKickoff >= FULL_TIME_CHECK_MS && obs.status !== "SCHEDULED";
    return couldBeOver ? 10 * MINUTE_MS : 30 * MINUTE_MS;
  }
  // Re-read before RESULT_CONFIRMATION_MS is up, then watch for late corrections.
  const sinceFinish = now.getTime() - (match.finishedAt ?? obs.observedAt).getTime();
  if (sinceFinish > DAY_MS) return null;
  if (sinceFinish < 30 * MINUTE_MS) return 10 * MINUTE_MS;
  return sinceFinish < 4 * HOUR_MS ? HOUR_MS : 6 * HOUR_MS;
}

/** Should a mapped match be polled on this run? */
export function shouldPollObservation(
  obs: { status: string; observedAt: Date },
  match: { kickoff: Date; finishedAt: Date | null },
  now: Date
): boolean {
  const interval = pollIntervalMs(obs, match, now);
  return (
    interval !== null && now.getTime() - obs.observedAt.getTime() >= interval - CRON_JITTER_MS
  );
}

/** Should a finished match with an unsettled corners pick have its stats looked up? */
export function shouldCheckStats(
  obs: { stats: unknown; statsCheckedAt: Date | null; observedAt: Date },
  match: { finishedAt: Date | null; statsStableSince: Date | null },
  now: Date
): boolean {
  const checkedAt = obs.statsCheckedAt?.getTime();
  if (checkedAt === undefined) return true;
  const t = now.getTime();
  if ((obs.stats as ObservedStats | null)?.corners && match.statsStableSince) {
    const recheckAt = match.statsStableSince.getTime() + STATS_RECHECK_MS;
    return t >= recheckAt && checkedAt < recheckAt;
  }
  const finishedAt = (match.finishedAt ?? obs.observedAt).getTime();
  return (
    t - finishedAt <= STATS_MISSING_WINDOW_MS &&
    t - checkedAt >= STATS_MISSING_RETRY_MS - CRON_JITTER_MS
  );
}

/** One date lookup per run, shared by mapping and polling. Null = the lookup failed. */
type FixturesOn = (date: string) => Promise<ApiFootballFixture[] | null>;

function dateLookup(result: ApiFootballSyncResult): FixturesOn {
  const byDate = new Map<string, ApiFootballFixture[] | null>();
  return async (date) => {
    const cached = byDate.get(date);
    if (cached !== undefined) return cached;
    result.requests++;
    let fixtures: ApiFootballFixture[] | null = null;
    try {
      fixtures = await fetchApiFootballFixturesByDate(date);
    } catch (err) {
      result.errors.push(`date ${date}: ${errorMessage(err)}`);
    }
    byDate.set(date, fixtures);
    return fixtures;
  };
}

async function mapUnmappedMatches(
  leagueByCompetition: Map<string, number>,
  fixturesOn: FixturesOn,
  now: Date,
  result: ApiFootballSyncResult
): Promise<void> {
  const dates = availableDates(now);
  const targets = await prisma.match.findMany({
    where: {
      competitionId: { in: [...leagueByCompetition.keys()] },
      scoreLocked: false,
      kickoff: {
        gte: new Date(`${dates[0]}T00:00:00.000Z`),
        lte: new Date(`${dates[2]}T23:59:59.999Z`),
      },
      legs: { some: { round: { status: { in: ["locked", "settled"] } } } },
      observations: { none: { provider: PROVIDER } },
      OR: [
        { apiFootballCheckedAt: null },
        { apiFootballCheckedAt: { lt: new Date(now.getTime() - API_FOOTBALL_MAPPING_RETRY_MS) } },
      ],
    },
    include: { legs: { select: { homeTeam: true, awayTeam: true } } },
    orderBy: { kickoff: "asc" },
  });
  if (targets.length === 0) return;

  const aliases = await loadAliasLookup();
  const taken = new Set(
    (
      await prisma.matchObservation.findMany({
        where: { provider: PROVIDER, match: { kickoff: { gte: new Date(now.getTime() - 5 * DAY_MS) } } },
        select: { externalId: true },
      })
    ).map((o) => o.externalId)
  );

  for (const match of targets) {
    const leagueId = leagueByCompetition.get(match.competitionId)!;
    const homeNames = [match.homeTeam];
    const awayNames = [match.awayTeam];
    for (const leg of match.legs) {
      if (isLegOrientationDirect(match.homeTeam, match.awayTeam, leg.homeTeam, leg.awayTeam)) {
        homeNames.push(leg.homeTeam);
        awayNames.push(leg.awayTeam);
      } else if (
        isLegOrientationReversed(match.homeTeam, match.awayTeam, leg.homeTeam, leg.awayTeam)
      ) {
        homeNames.push(leg.awayTeam);
        awayNames.push(leg.homeTeam);
      }
    }

    const pool: ApiFootballFixture[] = [];
    let lookupFailed = false;
    for (const date of mappingDates(match.kickoff)) {
      if (!dates.includes(date)) continue;
      const fixtures = await fixturesOn(date);
      if (fixtures) pool.push(...fixtures.filter((f) => f.league.id === leagueId));
      else lookupFailed = true;
    }
    // Not a miss: leave it for the next run rather than the 3-hour retry.
    if (lookupFailed) continue;
    const candidates = pool
      .filter((f) => !taken.has(String(f.fixture.id)))
      .map((f) => ({
        id: String(f.fixture.id),
        kickoff: new Date(f.fixture.date),
        home: f.teams.home.name,
        away: f.teams.away.name,
      }));

    const mapping = mapFixture(
      { kickoff: match.kickoff, homeNames: [...new Set(homeNames)], awayNames: [...new Set(awayNames)] },
      candidates,
      aliases
    );

    if (mapping.kind !== "mapped") {
      if (mapping.kind === "ambiguous") result.ambiguous++;
      else result.unmapped++;
      await prisma.match.update({
        where: { id: match.id },
        data: { apiFootballCheckedAt: now },
      });
      continue;
    }

    if (mapping.learned) {
      await recordLearnedAlias(mapping.learned, match.competitionId, aliases);
    }
    const fixture = pool.find((f) => String(f.fixture.id) === mapping.candidate.id)!;
    taken.add(mapping.candidate.id);
    await recordObservation({
      matchId: match.id,
      provider: PROVIDER,
      externalId: mapping.candidate.id,
      reversed: mapping.reversed,
      reading: apiFootballReading(fixture),
      existing: null,
      now,
    });
    await prisma.match.update({
      where: { id: match.id },
      data: { apiFootballCheckedAt: now },
    });
    const applied = await applyMatchConsensus(match.id, now);
    if (applied.scoreChanged) result.scoreChangedMatchIds.push(match.id);
    result.mapped++;
  }
}

async function pollMappedMatches(
  fixturesOn: FixturesOn,
  now: Date,
  result: ApiFootballSyncResult
): Promise<void> {
  const dates = availableDates(now);
  const observations = await prisma.matchObservation.findMany({
    where: {
      provider: PROVIDER,
      match: {
        scoreLocked: false,
        kickoff: {
          gte: new Date(`${dates[0]}T00:00:00.000Z`),
          lte: new Date(`${dates[2]}T23:59:59.999Z`),
        },
      },
    },
    include: { match: { select: { kickoff: true, finishedAt: true } } },
  });

  const due = new Set(observations.filter((obs) => shouldPollObservation(obs, obs.match, now)));
  const dueDates = new Set([...due].map((obs) => utcDate(obs.match.kickoff)));

  for (const date of dueDates) {
    const fixtures = await fixturesOn(date);
    if (!fixtures) continue;
    const byId = new Map(fixtures.map((f) => [String(f.fixture.id), f]));

    // The lookup covers the whole day, so refresh matches that aren't due too.
    for (const obs of observations) {
      if (utcDate(obs.match.kickoff) !== date) continue;
      let fixture = byId.get(obs.externalId) ?? null;
      if (!fixture && due.has(obs)) {
        // Moved to another day: ask for it directly.
        result.requests++;
        try {
          fixture = await fetchApiFootballFixtureById(obs.externalId);
        } catch (err) {
          result.errors.push(`fixture ${obs.externalId}: ${errorMessage(err)}`);
        }
        if (!fixture) {
          // Count it as a look, or this match would be due again on every run.
          await prisma.matchObservation.update({
            where: { id: obs.id },
            data: { observedAt: now },
          });
        }
      }
      if (!fixture) continue;
      result.polled++;
      await saveReading(obs, fixture, now, result);
    }
  }
}

/** Store a mapped fixture's latest reading and recompute its Match if anything changed. */
async function saveReading(
  obs: MatchObservation,
  fixture: ApiFootballFixture,
  now: Date,
  result: ApiFootballSyncResult
): Promise<void> {
  const hasStats = fixture.statistics !== undefined;
  const { changed } = await recordObservation({
    matchId: obs.matchId,
    provider: PROVIDER,
    externalId: obs.externalId,
    reversed: obs.reversed,
    reading: apiFootballReading(fixture),
    keepStats: !hasStats,
    statsCheckedAt: hasStats ? now : undefined,
    existing: obs,
    now,
  });
  if (!changed) return;
  const applied = await applyMatchConsensus(obs.matchId, now);
  if (applied.scoreChanged) result.scoreChangedMatchIds.push(obs.matchId);
}

/** Look up corners for finished matches that have a corners pick waiting on them. */
async function checkCornersStats(now: Date, result: ApiFootballSyncResult): Promise<void> {
  const observations = await prisma.matchObservation.findMany({
    where: {
      provider: PROVIDER,
      status: "FINISHED",
      extraTime: false, // corners cover the whole match, so these go to an admin
      match: {
        scoreLocked: false,
        kickoff: { gte: new Date(now.getTime() - 2 * DAY_MS) },
        legs: {
          some: {
            outcome: "pending",
            round: { status: { in: ["locked", "settled"] } },
            OR: [
              { marketType: { startsWith: "corners_" } },
              { marketType: { startsWith: "team_corners__" } },
            ],
          },
        },
      },
    },
    include: { match: { select: { finishedAt: true, statsStableSince: true } } },
    orderBy: { match: { kickoff: "asc" } },
  });

  const due = observations.filter((obs) => shouldCheckStats(obs, obs.match, now));
  for (const obs of due.slice(0, STATS_LOOKUPS_PER_RUN)) {
    const left = apiFootballRequestsLeft();
    if (left !== null && left <= API_FOOTBALL_SCORE_RESERVE) return;
    result.requests++;
    const fixture = await fetchApiFootballFixtureById(obs.externalId);
    result.statsChecked++;
    if (fixture) {
      // An empty response still counts as a check, so it waits for the retry.
      await saveReading(obs, { ...fixture, statistics: fixture.statistics ?? [] }, now, result);
    } else {
      await prisma.matchObservation.update({
        where: { id: obs.id },
        data: { statsCheckedAt: now },
      });
    }
  }
}

/**
 * API-Football results + stats sweep: map Matches that have locked legs onto
 * fixtures, refresh scores a whole day at a time, then look up corners for the
 * matches that need them. Sized for the free plan's 100 requests/day (see
 * DEPLOYMENT.md).
 */
export async function syncApiFootballResults(
  now: Date = new Date()
): Promise<ApiFootballSyncResult> {
  const result: ApiFootballSyncResult = {
    mapped: 0,
    unmapped: 0,
    ambiguous: 0,
    polled: 0,
    statsChecked: 0,
    requests: 0,
    scoreChangedMatchIds: [],
    quotaRemaining: null,
    errors: [],
  };

  const leagueByCompetition = new Map<string, number>();
  for (const competition of await getCompetitionsNeedingResults()) {
    if (competition.apiFootballLeagueId && !competition.manualSettlement) {
      leagueByCompetition.set(competition.id, competition.apiFootballLeagueId);
    }
  }

  const fixturesOn = dateLookup(result);
  const steps: [string, () => Promise<void>][] = [
    ["mapping", () => mapUnmappedMatches(leagueByCompetition, fixturesOn, now, result)],
    ["polling", () => pollMappedMatches(fixturesOn, now, result)],
    ["stats", () => checkCornersStats(now, result)],
  ];
  for (const [name, run] of steps) {
    try {
      await run();
    } catch (err) {
      result.errors.push(`${name}: ${errorMessage(err)}`);
    }
  }

  result.quotaRemaining = apiFootballQuota.remaining;
  return result;
}
