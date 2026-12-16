import { prisma } from "@tiki-acca/database";
import {
  anonymousPlayerName,
  avatarPath,
  computeCompetitionRanks,
  leaderboardWindow,
  minGroupAccasFor,
  minPlayerLegsFor,
  type LeaderboardPeriod,
  type LeaderboardsResponse,
  type PublicGroupLeaderboardRow,
  type PublicPlayerLeaderboardRow,
} from "@tiki-acca/shared";
import { isDeletedAccountEmail } from "@/lib/account-removal";
import { isDemoAccountEmail, isDemoGroup } from "@/lib/admin/demo-accounts";
import {
  legPoints,
  roundAccaDecided,
  roundAccaWon,
  roundGroupPoints,
  roundSortKey,
  statsRoundWhere,
  type RoundWithLegs,
} from "@/lib/stats/helpers";

/** Rows returned per board; your own standing is always in `me`. */
export const LEADERBOARD_ROW_LIMIT = 100;

export type StandingsUser = {
  id: string;
  name: string;
  email: string;
  avatarKey: string | null;
  showOnLeaderboards: boolean;
};

export type StandingsGroup = {
  id: string;
  name: string;
  inviteCode: string;
  ownerFirstName: string;
  ownerEmail: string;
  memberCount: number;
};

export type PlayerStanding = {
  rank: number;
  user: StandingsUser;
  points: number;
  legsWon: number;
  legsLost: number;
  legs: number;
};

export type GroupStanding = {
  rank: number;
  group: StandingsGroup;
  points: number;
  accasPlayed: number;
  accasWon: number;
};

/** Every player's points in the window (ranked when qualified), before any viewer is applied. */
export type LeaderboardStandings = {
  period: LeaderboardPeriod;
  periodLabel: string;
  from: Date | null;
  to: Date | null;
  minPlayerLegs: number;
  minGroupAccas: number;
  players: PlayerStanding[];
  groups: GroupStanding[];
  /** Totals for players below the minimum, so they can see how close they are. */
  unranked: Map<string, { points: number; legs: number }>;
};

const round2 = (n: number) => Number(n.toFixed(2));

function winRate(won: number, lost: number): number | null {
  const decided = won + lost;
  return decided > 0 ? Number(((won / decided) * 100).toFixed(1)) : null;
}

function inWindow(round: RoundWithLegs, from: Date | null, to: Date | null): boolean {
  const key = roundSortKey(round);
  if (from && key < from.getTime()) return false;
  if (to && key >= to.getTime()) return false;
  return true;
}

/**
 * Rank players by individual pick points and groups by group acca points
 * within a window — the same scoring as Performance, computed on read.
 * Demo and deleted accounts, demo groups and solo groups are left out.
 */
export function rankStandings(input: {
  period: LeaderboardPeriod;
  periodLabel: string;
  from: Date | null;
  to: Date | null;
  rounds: RoundWithLegs[];
  users: StandingsUser[];
  groups: StandingsGroup[];
}): LeaderboardStandings {
  const minPlayerLegs = minPlayerLegsFor(input.period);
  const minGroupAccas = minGroupAccasFor(input.period);
  const usersById = new Map(
    input.users
      .filter((u) => !isDemoAccountEmail(u.email) && !isDeletedAccountEmail(u.email))
      .map((u) => [u.id, u])
  );
  const groupsById = new Map(
    input.groups
      .filter(
        (g) => !isDemoGroup({ inviteCode: g.inviteCode, ownerEmail: g.ownerEmail })
      )
      .map((g) => [g.id, g])
  );

  const playerTotals = new Map<
    string,
    { points: number; legsWon: number; legsLost: number; legs: number }
  >();
  const groupTotals = new Map<
    string,
    { points: number; accasPlayed: number; accasWon: number }
  >();

  for (const round of input.rounds) {
    if (!groupsById.has(round.groupId)) continue;
    if (!inWindow(round, input.from, input.to)) continue;

    for (const leg of round.legs) {
      if (leg.outcome === "pending" || !usersById.has(leg.userId)) continue;
      const entry = playerTotals.get(leg.userId) ?? {
        points: 0,
        legsWon: 0,
        legsLost: 0,
        legs: 0,
      };
      entry.points += legPoints(leg, round);
      entry.legs += 1;
      if (leg.outcome === "won") entry.legsWon += 1;
      if (leg.outcome === "lost") entry.legsLost += 1;
      playerTotals.set(leg.userId, entry);
    }

    if (roundAccaDecided(round)) {
      const entry = groupTotals.get(round.groupId) ?? {
        points: 0,
        accasPlayed: 0,
        accasWon: 0,
      };
      entry.points += roundGroupPoints(round);
      entry.accasPlayed += 1;
      if (roundAccaWon(round)) entry.accasWon += 1;
      groupTotals.set(round.groupId, entry);
    }
  }

  const unranked = new Map<string, { points: number; legs: number }>();
  const qualifiedPlayers = [...playerTotals.entries()]
    .filter(([userId, t]) => {
      if (t.legs >= minPlayerLegs) return true;
      unranked.set(userId, { points: round2(t.points), legs: t.legs });
      return false;
    })
    .map(([userId, t]) => ({
      user: usersById.get(userId)!,
      points: round2(t.points),
      legsWon: t.legsWon,
      legsLost: t.legsLost,
      legs: t.legs,
    }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        (winRate(b.legsWon, b.legsLost) ?? 0) - (winRate(a.legsWon, a.legsLost) ?? 0) ||
        b.legs - a.legs ||
        a.user.name.localeCompare(b.user.name)
    );
  const playerRanks = computeCompetitionRanks(qualifiedPlayers.map((p) => p.points));

  const qualifiedGroups = [...groupTotals.entries()]
    .map(([groupId, t]) => ({ group: groupsById.get(groupId)!, ...t }))
    .filter((g) => g.group.memberCount >= 2 && g.accasPlayed >= minGroupAccas)
    .map((g) => ({ ...g, points: round2(g.points) }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.accasWon - a.accasWon ||
        a.group.name.localeCompare(b.group.name)
    );
  const groupRanks = computeCompetitionRanks(qualifiedGroups.map((g) => g.points));

  return {
    period: input.period,
    periodLabel: input.periodLabel,
    from: input.from,
    to: input.to,
    minPlayerLegs,
    minGroupAccas,
    players: qualifiedPlayers.map((p, i) => ({ rank: playerRanks[i]!, ...p })),
    groups: qualifiedGroups.map((g, i) => ({ rank: groupRanks[i]!, ...g })),
    unranked,
  };
}

/** Project standings for one viewer: hide opted-out players, flag your rows. */
export function leaderboardsForViewer(
  standings: LeaderboardStandings,
  viewer: { userId: string; groupIds: string[]; showOnLeaderboards: boolean },
  generatedAt: Date,
  limit = LEADERBOARD_ROW_LIMIT
): LeaderboardsResponse {
  const myGroups = new Set(viewer.groupIds);

  const players: PublicPlayerLeaderboardRow[] = standings.players
    .slice(0, limit)
    .map((p) => {
      const isMe = p.user.id === viewer.userId;
      const visible = p.user.showOnLeaderboards;
      const shown = visible || isMe;
      return {
        rank: p.rank,
        userId: shown ? p.user.id : null,
        name: shown ? p.user.name : anonymousPlayerName(p.rank),
        avatarUrl: shown ? avatarPath(p.user.avatarKey) : null,
        points: p.points,
        legsWon: p.legsWon,
        legsLost: p.legsLost,
        legs: p.legs,
        winRate: winRate(p.legsWon, p.legsLost),
        isMe,
        visible,
      };
    });

  const groups: PublicGroupLeaderboardRow[] = standings.groups
    .slice(0, limit)
    .map((g) => ({
      rank: g.rank,
      groupId: g.group.id,
      name: g.group.name,
      ownerFirstName: g.group.ownerFirstName,
      memberCount: g.group.memberCount,
      points: g.points,
      accasPlayed: g.accasPlayed,
      accasWon: g.accasWon,
      winRate: winRate(g.accasWon, g.accasPlayed - g.accasWon),
      isMine: myGroups.has(g.group.id),
    }));

  const mine = standings.players.find((p) => p.user.id === viewer.userId);
  const unranked = standings.unranked.get(viewer.userId);
  const myLegs = mine?.legs ?? unranked?.legs ?? 0;

  return {
    period: standings.period,
    periodLabel: standings.periodLabel,
    from: standings.from?.toISOString() ?? null,
    to: standings.to?.toISOString() ?? null,
    minPlayerLegs: standings.minPlayerLegs,
    minGroupAccas: standings.minGroupAccas,
    totalPlayers: standings.players.length,
    totalGroups: standings.groups.length,
    players,
    groups,
    me: {
      playerRank: mine?.rank ?? null,
      playerPoints: mine?.points ?? unranked?.points ?? 0,
      playerLegs: myLegs,
      legsNeeded: mine ? 0 : Math.max(0, standings.minPlayerLegs - myLegs),
      showOnLeaderboards: viewer.showOnLeaderboards,
    },
    generatedAt: generatedAt.toISOString(),
  };
}

async function loadStandings(
  period: LeaderboardPeriod,
  now: Date
): Promise<LeaderboardStandings> {
  const window = leaderboardWindow(period, now);
  const range =
    window.from && window.to ? { gte: window.from, lt: window.to } : undefined;

  const rounds = await prisma.round.findMany({
    where: range
      ? {
          AND: [
            statsRoundWhere,
            {
              OR: [
                { settledAt: range },
                { settledAt: null, lockedAt: range },
              ],
            },
          ],
        }
      : statsRoundWhere,
    include: { legs: true },
  });

  const groupIds = [...new Set(rounds.map((r) => r.groupId))];
  const userIds = [...new Set(rounds.flatMap((r) => r.legs.map((l) => l.userId)))];

  const [groups, users] = await Promise.all([
    prisma.group.findMany({
      where: { id: { in: groupIds } },
      select: {
        id: true,
        name: true,
        inviteCode: true,
        owner: { select: { firstName: true, email: true } },
        _count: { select: { members: true } },
      },
    }),
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        name: true,
        email: true,
        avatarKey: true,
        showOnLeaderboards: true,
      },
    }),
  ]);

  return rankStandings({
    period,
    periodLabel: window.label,
    from: window.from,
    to: window.to,
    rounds,
    users,
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      inviteCode: g.inviteCode,
      ownerFirstName: g.owner.firstName,
      ownerEmail: g.owner.email,
      memberCount: g._count.members,
    })),
  });
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<
  LeaderboardPeriod,
  { at: number; standings: Promise<LeaderboardStandings> }
>();

/** Standings for a period, recomputed at most once a minute per instance. */
export function getLeaderboardStandings(
  period: LeaderboardPeriod,
  now: Date = new Date()
): Promise<LeaderboardStandings> {
  const hit = cache.get(period);
  if (hit && now.getTime() - hit.at < CACHE_TTL_MS) return hit.standings;
  const standings = loadStandings(period, now);
  cache.set(period, { at: now.getTime(), standings });
  standings.catch(() => cache.delete(period));
  return standings;
}

/** Drop cached standings (tests; after an account opts out). */
export function clearLeaderboardCache(): void {
  cache.clear();
}
