import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { prisma } from "@tiki-acca/database";
import { resolveRoundOutcomes } from "@/lib/settlement/resolve-round-outcomes";
import { ensureMatchesForLockedLegs } from "./ensure-leg-matches";
import { teamNamesMatch } from "./football-data";
import { reconcileMatchLegOutcomes } from "./reconcile-match-legs";
import { canonicalTeamName } from "./team-names";

const groupIds: string[] = [];
const userIds: string[] = [];
const competitionIds: string[] = [];
const HOUR_MS = 60 * 60 * 1000;

// The function scans every locked leg around `now`; a date in the past keeps
// it off other tests' legs. Assertions still only look at our own rows.
const NOW = new Date("2001-05-05T18:00:00.000Z");
const KICKOFF = new Date(NOW.getTime() - 3 * HOUR_MS);

after(async () => {
  await prisma.group.deleteMany({ where: { id: { in: groupIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.match.deleteMany({ where: { competitionId: { in: competitionIds } } });
  await prisma.teamAlias.deleteMany({ where: { competitionId: { in: competitionIds } } });
  await prisma.$disconnect();
});

type Fixture = { home: string; away: string };

function uniqueSuffix() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * A finished 2–1 the feed created under its own spelling, and a locked home-win
 * pick on the same fixture under the odds feed's, not linked yet.
 */
async function createPick(feed: Fixture, odds: Fixture) {
  const suffix = uniqueSuffix();
  const competitionId = `ensure-${suffix}`;
  competitionIds.push(competitionId);

  const feedMatch = await prisma.match.create({
    data: {
      competitionId,
      kickoff: KICKOFF,
      homeTeam: feed.home,
      awayTeam: feed.away,
      status: "FINISHED",
      homeGoals: 2,
      awayGoals: 1,
      finishedAt: NOW,
      // Not confirmed yet, so reconcile writes the leg without settling the round.
      scoreStableSince: new Date(),
      resultSource: "single",
    },
  });

  const user = await prisma.user.create({
    data: {
      firstName: "Ensure",
      lastName: "Tester",
      name: "Ensure Tester",
      email: `ensure-${suffix}@example.test`,
      passwordHash: "not-a-real-hash",
    },
  });
  userIds.push(user.id);

  const group = await prisma.group.create({
    data: {
      name: `Ensure test ${suffix}`,
      inviteCode: Math.random().toString(36).slice(2, 12),
      ownerId: user.id,
      members: { create: { userId: user.id, role: "owner" } },
      rounds: {
        create: {
          status: "locked",
          betNumber: 1,
          lockedAt: KICKOFF,
          legsPerMember: 1,
          legs: {
            create: {
              userId: user.id,
              fixtureId: `evt-${suffix}`,
              homeTeam: odds.home,
              awayTeam: odds.away,
              competitionId,
              competition: "Test League",
              kickoff: KICKOFF,
              marketType: "match_winner",
              marketLabel: "Match Result",
              selectionId: "home",
              selectionLabel: odds.home,
              odds: 1.7,
              bookmakerId: "williamhill",
              bookmakerName: "William Hill",
            },
          },
        },
      },
    },
    include: { rounds: { include: { legs: true } } },
  });
  groupIds.push(group.id);

  return { competitionId, feedMatch, legId: group.rounds[0]!.legs[0]!.id };
}

/** Link, then check both routes that read the score back onto the pick. */
async function assertLinksAndResolves(
  pick: Awaited<ReturnType<typeof createPick>>,
  outcome: "won" | "lost"
) {
  await ensureMatchesForLockedLegs(NOW);

  assert.equal(await prisma.match.count({ where: { competitionId: pick.competitionId } }), 1);
  const leg = await prisma.leg.findUniqueOrThrow({ where: { id: pick.legId } });
  assert.equal(leg.matchId, pick.feedMatch.id);

  const resolved = await resolveRoundOutcomes([leg]);
  assert.equal(
    resolved.ready ? resolved.outcomeMap.get(leg.id) : resolved.resolved.get(leg.id),
    outcome
  );

  await reconcileMatchLegOutcomes(pick.feedMatch.id);
  const after = await prisma.leg.findUniqueOrThrow({ where: { id: pick.legId } });
  assert.equal(after.outcome, outcome);
}

describe("teamNamesMatch", () => {
  it("treats provider spellings of one team as the same", () => {
    for (const [feed, odds] of [
      ["Brighton & Hove Albion FC", "Brighton and Hove Albion"],
      ["FC Bayern München", "Bayern Munich"],
      ["Bayer 04 Leverkusen", "Bayer Leverkusen"],
      ["TSG 1899 Hoffenheim", "TSG Hoffenheim"],
      ["Club Atlético de Madrid", "Atlético Madrid"],
      ["Athletic Club", "Athletic Bilbao"],
      ["RC Celta de Vigo", "Celta Vigo"],
      ["FC Internazionale Milano", "Inter Milan"],
      ["Racing Club de Lens", "RC Lens"],
      ["Stade Rennais FC 1901", "Rennes"],
      ["Sporting Clube de Portugal", "Sporting Lisbon"],
      ["CA Mineiro", "Atletico Mineiro"],
      ["Türkiye", "Turkey"],
    ] as const) {
      assert.equal(teamNamesMatch(feed, odds), true, `${feed} / ${odds}`);
    }
  });

  it("keeps different teams apart", () => {
    for (const [a, b] of [
      ["Manchester United FC", "Manchester City"],
      ["Brighton & Hove Albion FC", "West Bromwich Albion"],
      ["Club Atlético de Madrid", "Real Madrid"],
      ["Athletic Club", "Atlético Madrid"],
      ["FC Bayern München", "Bayer Leverkusen"],
      ["FC Internazionale Milano", "AC Milan"],
      ["Sporting Clube de Portugal", "Sporting Braga"],
    ] as const) {
      assert.equal(teamNamesMatch(a, b), false, `${a} / ${b}`);
    }
  });
});

describe("ensureMatchesForLockedLegs", () => {
  it("links to the feed's match when both teams are spelled differently", async () => {
    for (const [feed, odds] of [
      [
        { home: "Tottenham Hotspur FC", away: "Brighton & Hove Albion FC" },
        { home: "Tottenham Hotspur", away: "Brighton and Hove Albion" },
      ],
      [
        { home: "FC Bayern München", away: "Bayer 04 Leverkusen" },
        { home: "Bayern Munich", away: "Bayer Leverkusen" },
      ],
      [
        { home: "FC Internazionale Milano", away: "AC Milan" },
        { home: "Inter Milan", away: "AC Milan" },
      ],
    ] as const) {
      await assertLinksAndResolves(await createPick(feed, odds), "won");
    }
  });

  it("links on one known team and learns the other's spelling for next time", async () => {
    const tag = Math.random().toString(36).slice(2, 10);
    const feedName = `Fotbal ${tag} Praha`;
    const oddsName = `Prague ${tag}`;

    const first = await createPick(
      { home: feedName, away: "Spain" },
      { home: oddsName, away: "Spain" }
    );
    await assertLinksAndResolves(first, "won");
    assert.equal(
      await prisma.teamAlias.count({
        where: { alias: canonicalTeamName(feedName), canonical: canonicalTeamName(oddsName) },
      }),
      1
    );

    // Listed the other way round: only the learned name identifies this side,
    // and the score has to be swapped onto the pick.
    const second = await createPick(
      { home: "Spain", away: feedName },
      { home: oddsName, away: "Spain" }
    );
    await assertLinksAndResolves(second, "lost");
  });

  it("creates a match when the feed has a different fixture at that time", async () => {
    const pick = await createPick(
      { home: "Real Madrid CF", away: "Valencia CF" },
      { home: "Atlético Madrid", away: "Sevilla" }
    );
    await ensureMatchesForLockedLegs(NOW);

    const leg = await prisma.leg.findUniqueOrThrow({ where: { id: pick.legId } });
    assert.ok(leg.matchId);
    assert.notEqual(leg.matchId, pick.feedMatch.id);
  });
});
