import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { prisma } from "@tiki-acca/database";
import { ensureMatchesForLockedLegs } from "./ensure-leg-matches";
import { teamNamesMatch } from "./football-data";
import { resolveRoundOutcomes } from "@/lib/settlement/resolve-round-outcomes";

const groupIds: string[] = [];
const userIds: string[] = [];
const competitionIds: string[] = [];
const HOUR_MS = 60 * 60 * 1000;

after(async () => {
  await prisma.group.deleteMany({ where: { id: { in: groupIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.match.deleteMany({ where: { competitionId: { in: competitionIds } } });
  await prisma.$disconnect();
});

describe("teamNamesMatch", () => {
  it("treats provider spellings of one team as the same", () => {
    assert.equal(teamNamesMatch("Brighton & Hove Albion FC", "Brighton and Hove Albion"), true);
    assert.equal(teamNamesMatch("Club Atlético de Madrid", "Club Atletico de Madrid"), true);
    assert.equal(teamNamesMatch("Türkiye", "Turkey"), true);
  });

  it("keeps different teams apart", () => {
    assert.equal(teamNamesMatch("Manchester United FC", "Manchester City"), false);
    assert.equal(teamNamesMatch("Brighton & Hove Albion FC", "West Bromwich Albion"), false);
  });
});

describe("ensureMatchesForLockedLegs", () => {
  it("links a pick to the feed's match when the feed writes & for and", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const competitionId = `ensure-${suffix}`;
    competitionIds.push(competitionId);
    // The function scans every locked leg around `now`; a date in the past
    // keeps it off other tests' legs.
    const now = new Date("2001-05-05T18:00:00.000Z");
    const kickoff = new Date(now.getTime() - 3 * HOUR_MS);
    const finishedAt = new Date(now.getTime() - HOUR_MS);

    const feedMatch = await prisma.match.create({
      data: {
        competitionId,
        kickoff,
        homeTeam: "Tottenham Hotspur FC",
        awayTeam: "Brighton & Hove Albion FC",
        status: "FINISHED",
        homeGoals: 2,
        awayGoals: 1,
        finishedAt,
        scoreStableSince: finishedAt,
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
            lockedAt: kickoff,
            legsPerMember: 1,
            legs: {
              create: {
                userId: user.id,
                fixtureId: `evt-${suffix}`,
                homeTeam: "Tottenham Hotspur",
                awayTeam: "Brighton and Hove Albion",
                competitionId,
                competition: "Premier League",
                kickoff,
                marketType: "both_teams_score",
                marketLabel: "Both Teams to Score",
                selectionId: "yes",
                selectionLabel: "Yes",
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
    const legId = group.rounds[0]!.legs[0]!.id;

    const result = await ensureMatchesForLockedLegs(now);

    assert.equal(result.created, 0);
    assert.equal(result.adopted, 1);
    assert.equal(await prisma.match.count({ where: { competitionId } }), 1);

    const leg = await prisma.leg.findUniqueOrThrow({ where: { id: legId } });
    assert.equal(leg.matchId, feedMatch.id);

    // The score must also be readable from the leg's spelling of the teams.
    const resolved = await resolveRoundOutcomes([leg]);
    assert.equal(resolved.ready, true);
    assert.equal(resolved.ready && resolved.outcomeMap.get(legId), "won");
  });
});
