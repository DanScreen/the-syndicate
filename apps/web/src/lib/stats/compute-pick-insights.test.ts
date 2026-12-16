import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computePickInsights, pickStreaks, selectionSideFor } from "./compute-pick-insights";
import { testLeg, testRound } from "./test-fixtures";

const day = (d: string) => ({ kickoff: new Date(`${d}T15:00:00Z`) });

describe("pickStreaks", () => {
  it("tracks current and longest runs, skipping voids", () => {
    assert.deepEqual(pickStreaks(["won", "won", "void", "won", "lost", "lost"]), {
      current: { kind: "lost", length: 2 },
      longestWin: 3,
      longestLoss: 2,
    });
    assert.deepEqual(pickStreaks(["void"]), {
      current: null,
      longestWin: 0,
      longestLoss: 0,
    });
  });
});

describe("selectionSideFor", () => {
  it("classifies home, away, draw and other markets", () => {
    const base = { homeTeam: "Arsenal", awayTeam: "Chelsea" };
    assert.equal(selectionSideFor({ ...base, selectionId: "home", selectionLabel: "Arsenal" }), "home");
    assert.equal(selectionSideFor({ ...base, selectionId: "away", selectionLabel: "Chelsea" }), "away");
    assert.equal(selectionSideFor({ ...base, selectionId: "draw", selectionLabel: "Draw" }), "draw");
    assert.equal(selectionSideFor({ ...base, selectionId: "over", selectionLabel: "Over 2.5" }), "other");
  });
});

describe("computePickInsights", () => {
  const rounds = [
    // Acca won: both legs won.
    testRound("r1", [
      testLeg("me", "won", 1.4, day("2026-10-04")),
      testLeg("mate", "won", 2.0, day("2026-10-04")),
    ]),
    // Busted by my leg alone.
    testRound("r2", [
      testLeg("me", "lost", 2.5, { ...day("2026-11-01"), selectionLabel: "Chelsea", selectionId: "away" }),
      testLeg("mate", "won", 1.8, day("2026-11-01")),
    ]),
    // Busted by both; my leg won, plus a void.
    testRound("r3", [
      testLeg("me", "won", 3.5, { ...day("2026-11-08"), legIndex: 1, selectionLabel: "Draw", selectionId: "draw" }),
      testLeg("me", "void", 1.9, { ...day("2026-11-08"), legIndex: 2 }),
      testLeg("mate", "lost", 1.6, day("2026-11-08")),
    ]),
  ].map((round) => ({ round, groupName: "Lads" }));

  const insights = computePickInsights(rounds, "me");

  it("splits picks into odds bands with actual vs implied rates", () => {
    const byKey = Object.fromEntries(insights.oddsBands.map((b) => [b.key, b]));
    assert.equal(byKey.under150!.legs, 1);
    assert.equal(byKey.under150!.winRate, 100);
    assert.equal(byKey.under150!.impliedWinRate, 71.4);
    assert.equal(byKey["150to199"]!.legs, 1); // the void
    assert.equal(byKey["150to199"]!.winRate, null);
    assert.equal(byKey["200to299"]!.netPoints, -1);
    assert.equal(byKey["300plus"]!.netPoints, 2.5);
  });

  it("splits by side backed", () => {
    const byKey = Object.fromEntries(insights.sides.map((s) => [s.key, s]));
    assert.equal(byKey.home!.legs, 2);
    assert.equal(byKey.away!.winRate, 0);
    assert.equal(byKey.draw!.avgPoints, 2.5);
    assert.equal(byKey.other!.legs, 0);
  });

  it("groups returns by kickoff month", () => {
    assert.deepEqual(
      insights.months.map((m) => [m.month, m.label, m.legs, m.netPoints]),
      [
        ["2026-10", "Oct 2026", 1, 0.4],
        ["2026-11", "Nov 2026", 3, 1.5],
      ]
    );
  });

  it("compares wins with the odds' expectation", () => {
    // 1/1.4 + 1/2.5 + 1/3.5 = 1.4
    assert.deepEqual(insights.value, {
      decidedLegs: 3,
      actualWins: 2,
      expectedWins: 1.4,
      difference: 0.6,
    });
  });

  it("lists biggest wins and streaks in kickoff order", () => {
    assert.deepEqual(
      insights.topWins.map((w) => [w.selectionLabel, w.points, w.groupName]),
      [
        ["Draw", 2.5, "Lads"],
        ["Arsenal", 0.4, "Lads"],
      ]
    );
    assert.deepEqual(insights.streaks, {
      current: { kind: "won", length: 1 },
      longestWin: 1,
      longestLoss: 1,
    });
  });

  it("counts how your picks shaped the accas", () => {
    assert.deepEqual(insights.acca, {
      accasPlayed: 3,
      accasWon: 1,
      yourLegsLanded: 2,
      yourLegLost: 1,
      onlyYourLegLost: 1,
    });
  });

  it("is empty with no settled picks", () => {
    const empty = computePickInsights([], "me");
    assert.equal(empty.value, null);
    assert.equal(empty.streaks.current, null);
    assert.ok(empty.oddsBands.every((b) => b.legs === 0));
    assert.equal(empty.months.length, 0);
  });
});
