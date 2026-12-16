import type { Leg } from "@prisma/client";
import type { RoundWithLegs } from "./helpers";

let legSeq = 0;

/** Minimal leg for stats tests; fields the stats code doesn't read are filler. */
export function testLeg(
  userId: string,
  outcome: string,
  odds: number,
  extra: Partial<Leg> = {}
): Leg {
  return {
    id: `${userId}-leg-${++legSeq}`,
    roundId: "r",
    userId,
    legIndex: 1,
    fixtureId: "f",
    homeTeam: "Arsenal",
    awayTeam: "Chelsea",
    competitionId: "premier-league",
    competition: "Premier League",
    matchId: null,
    kickoff: new Date("2026-11-01T15:00:00Z"),
    marketType: "match_winner",
    marketLabel: "Match result",
    selectionId: "home",
    selectionLabel: "Arsenal",
    odds,
    bookmakerId: "b",
    bookmakerName: "Bookie",
    betslipUrl: null,
    bookmakerLinks: null,
    outcome,
    pointsAwarded: 0,
    createdAt: new Date("2026-10-30T00:00:00Z"),
    updatedAt: new Date("2026-10-30T00:00:00Z"),
    ...extra,
  };
}

/** Settled round (settledAt = `settledAt`) holding `legs`. */
export function testRound(
  id: string,
  legs: Leg[],
  opts: { groupId?: string; settledAt?: string; status?: string } = {}
): RoundWithLegs {
  const status = opts.status ?? "settled";
  const at = new Date(opts.settledAt ?? "2026-11-02T12:00:00Z");
  const combinedOdds = legs.reduce((p, l) => p * l.odds, 1);
  return {
    id,
    groupId: opts.groupId ?? "g1",
    status,
    combinedOdds,
    settledAt: status === "settled" ? at : null,
    lockedAt: at,
    createdAt: new Date(at.getTime() - 86_400_000),
    legs: legs.map((l) => ({ ...l, roundId: id })),
  } as unknown as RoundWithLegs;
}
