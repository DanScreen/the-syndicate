import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Leg } from "@prisma/client";
import {
  leaderboardsForViewer,
  rankStandings,
  type StandingsGroup,
  type StandingsUser,
} from "./compute-public-leaderboards";
import { testLeg, testRound } from "@/lib/stats/test-fixtures";

function user(id: string, extra: Partial<StandingsUser> = {}): StandingsUser {
  return {
    id,
    name: `User ${id}`,
    email: `${id}@example.com`,
    avatarKey: `key-${id}`,
    showOnLeaderboards: true,
    ...extra,
  };
}

function group(id: string, extra: Partial<StandingsGroup> = {}): StandingsGroup {
  return {
    id,
    name: `Group ${id}`,
    inviteCode: `CODE${id}`,
    ownerFirstName: "Sam",
    ownerEmail: `owner-${id}@example.com`,
    memberCount: 3,
    ...extra,
  };
}

/** One settled round per call, each member's leg as given. */
function rounds(groupId: string, count: number, legs: () => Leg[], settledAt = "2026-11-02T12:00:00Z") {
  return Array.from({ length: count }, (_, i) =>
    testRound(`${groupId}-r${i}`, legs(), { groupId, settledAt })
  );
}

const users = [
  user("a"),
  user("b", { showOnLeaderboards: false }),
  user("c"),
  user("demo", { email: "x@demo.tikiacca.com" }),
  user("gone", { email: "deleted-1@removed.tikiacca.com" }),
];

const groups = [
  group("g1"),
  group("g2"),
  group("solo", { memberCount: 1 }),
  group("demo", { inviteCode: "DEMO24" }),
];

const allRounds = [
  // g1: a wins at 2.0, b loses — five busted accas.
  ...rounds("g1", 5, () => [testLeg("a", "won", 2), testLeg("b", "lost", 1.5)]),
  // g2: c and the deleted account both win at 1.5 — five won accas.
  ...rounds("g2", 5, () => [testLeg("c", "won", 1.5), testLeg("gone", "won", 1.5)]),
  // Solo group and demo group never rank.
  ...rounds("solo", 5, () => [testLeg("a", "won", 3)]),
  ...rounds("demo", 5, () => [testLeg("demo", "won", 5), testLeg("demo", "won", 5)]),
  // Outside the window.
  ...rounds("g1", 2, () => [testLeg("b", "won", 10), testLeg("a", "won", 10)], "2026-01-01T12:00:00Z"),
];

const standings = rankStandings({
  period: "season",
  periodLabel: "2026–27 Season",
  from: new Date("2026-07-20T00:00:00Z"),
  to: new Date("2027-07-01T00:00:00Z"),
  rounds: allRounds,
  users,
  groups,
});

describe("rankStandings", () => {
  it("ranks players by pick points in the window, without demo or deleted accounts", () => {
    assert.deepEqual(
      standings.players.map((p) => [p.rank, p.user.id, p.points, p.legs]),
      [
        // a: 5 × +1 in g1 and 5 × +2 in the solo group.
        [1, "a", 15, 10],
        [2, "c", 2.5, 5],
        [3, "b", -5, 5],
      ]
    );
  });

  it("ranks groups by acca points, skipping solo and demo groups", () => {
    assert.deepEqual(
      standings.groups.map((g) => [g.rank, g.group.id, g.points, g.accasWon, g.accasPlayed]),
      [
        // 1.5 × 1.5 − 1 = 1.25 a win.
        [1, "g2", 6.25, 5, 5],
        [2, "g1", -5, 0, 5],
      ]
    );
  });

  it("leaves players under the minimum unranked but tracks their legs", () => {
    const few = rankStandings({
      period: "season",
      periodLabel: "2026–27 Season",
      from: null,
      to: null,
      rounds: rounds("g1", 2, () => [testLeg("a", "won", 2), testLeg("b", "won", 2)]),
      users,
      groups,
    });
    assert.equal(few.players.length, 0);
    assert.equal(few.groups.length, 0);
    assert.deepEqual(few.unranked.get("a"), { points: 2, legs: 2 });
  });
});

describe("leaderboardsForViewer", () => {
  const now = new Date("2026-12-16T12:00:00Z");

  it("hides opted-out players from others", () => {
    const body = leaderboardsForViewer(
      standings,
      { userId: "a", groupIds: ["g1"], showOnLeaderboards: true },
      now
    );
    const hidden = body.players.find((p) => p.rank === 3)!;
    assert.equal(hidden.name, "Player #3");
    assert.equal(hidden.userId, null);
    assert.equal(hidden.avatarUrl, null);
    assert.equal(hidden.visible, false);
    assert.equal(body.players[0]!.isMe, true);
    assert.equal(body.players[0]!.avatarUrl, "/api/avatars/key-a");
    assert.deepEqual(
      body.groups.map((g) => [g.groupId, g.isMine, g.winRate]),
      [
        ["g2", false, 100],
        ["g1", true, 0],
      ]
    );
    assert.equal(body.me.playerRank, 1);
    assert.equal(body.me.legsNeeded, 0);
    assert.equal(body.totalPlayers, 3);
  });

  it("still shows opted-out players their own row", () => {
    const body = leaderboardsForViewer(
      standings,
      { userId: "b", groupIds: ["g1"], showOnLeaderboards: false },
      now
    );
    const mine = body.players.find((p) => p.isMe)!;
    assert.equal(mine.name, "User b");
    assert.equal(mine.visible, false);
    assert.equal(body.me.showOnLeaderboards, false);
  });

  it("tells an unranked viewer how many legs they need", () => {
    const body = leaderboardsForViewer(
      standings,
      { userId: "newbie", groupIds: [], showOnLeaderboards: true },
      now
    );
    assert.equal(body.me.playerRank, null);
    assert.equal(body.me.legsNeeded, 5);
  });

  it("caps rows at the limit", () => {
    const body = leaderboardsForViewer(
      standings,
      { userId: "a", groupIds: [], showOnLeaderboards: true },
      now,
      1
    );
    assert.equal(body.players.length, 1);
    assert.equal(body.totalPlayers, 3);
  });
});
