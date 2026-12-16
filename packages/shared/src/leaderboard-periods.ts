import type { LeaderboardPeriod } from "./api-types";

/**
 * Platform-wide season windows for public leaderboards. Code-defined: add the
 * next season here before it starts. A round counts toward the window its
 * settlement (or lock, while in play) falls in. `end` is exclusive.
 */
export type SeasonWindow = {
  id: string;
  label: string;
  start: string;
  end: string;
};

export const SEASONS: readonly SeasonWindow[] = [
  {
    id: "world-cup-2026",
    label: "World Cup 2026",
    start: "2026-06-01T00:00:00.000Z",
    end: "2026-07-20T00:00:00.000Z",
  },
  {
    id: "2026-27",
    label: "2026–27 Season",
    start: "2026-07-20T00:00:00.000Z",
    end: "2027-07-01T00:00:00.000Z",
  },
  {
    id: "2027-28",
    label: "2027–28 Season",
    start: "2027-07-01T00:00:00.000Z",
    end: "2028-07-01T00:00:00.000Z",
  },
];

/** Season containing `now`, else the most recent one that has started, else the first. */
export function currentSeason(now: Date = new Date()): SeasonWindow {
  const t = now.getTime();
  const containing = SEASONS.find(
    (s) => Date.parse(s.start) <= t && t < Date.parse(s.end)
  );
  if (containing) return containing;
  const started = SEASONS.filter((s) => Date.parse(s.start) <= t);
  return started[started.length - 1] ?? SEASONS[0]!;
}

export type LeaderboardWindow = {
  period: LeaderboardPeriod;
  label: string;
  from: Date | null;
  to: Date | null;
};

/** Date window a leaderboard period covers at `now` (month = calendar month, UTC). */
export function leaderboardWindow(
  period: LeaderboardPeriod,
  now: Date = new Date()
): LeaderboardWindow {
  if (period === "all") {
    return { period, label: "All time", from: null, to: null };
  }
  if (period === "month") {
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const label = from.toLocaleDateString("en-GB", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    return { period, label, from, to };
  }
  const season = currentSeason(now);
  return {
    period,
    label: season.label,
    from: new Date(season.start),
    to: new Date(season.end),
  };
}

/** Settled legs a player needs in the window to appear on the player board. */
export function minPlayerLegsFor(period: LeaderboardPeriod): number {
  return period === "month" ? 3 : 5;
}

/** Decided accas a group needs in the window to appear on the group board. */
export function minGroupAccasFor(period: LeaderboardPeriod): number {
  return period === "month" ? 2 : 3;
}

/** Period the Leaderboards page opens on (and the API's default). */
export const DEFAULT_LEADERBOARD_PERIOD: LeaderboardPeriod = "all";

export const LEADERBOARD_PERIOD_OPTIONS: readonly {
  value: LeaderboardPeriod;
  label: string;
}[] = [
  { value: "all", label: "All time" },
  { value: "season", label: "This season" },
  { value: "month", label: "This month" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

function formatWindowDate(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * When the season board's window starts and ends, e.g. "Runs 20 July 2026 –
 * 30 June 2027". `to` is exclusive, so the last day shown is the day before.
 * Null for other periods: the month and all-time labels already say it.
 */
export function describeSeasonDates(window: {
  period: LeaderboardPeriod;
  from: string | Date | null;
  to: string | Date | null;
}): string | null {
  if (window.period !== "season" || !window.from || !window.to) return null;
  const from = new Date(window.from);
  const lastDay = new Date(new Date(window.to).getTime() - DAY_MS);
  return `Runs ${formatWindowDate(from)} – ${formatWindowDate(lastDay)}`;
}

/** Name shown for a player who has turned off "Show me on public leaderboards". */
export function anonymousPlayerName(rank: number): string {
  return `Player #${rank}`;
}

/** One-line standing shown under the period name on the leaderboard. */
export function describeLeaderboardStanding(
  me: { playerRank: number | null; legsNeeded: number },
  totalPlayers: number
): string {
  if (me.playerRank != null) {
    return `You're #${me.playerRank} of ${totalPlayers} ${totalPlayers === 1 ? "player" : "players"}`;
  }
  const legs = me.legsNeeded === 1 ? "1 more settled pick" : `${me.legsNeeded} more settled picks`;
  return `${legs} to make this board`;
}
