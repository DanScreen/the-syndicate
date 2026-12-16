import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  OddsValueInsight,
  PickInsights,
  UserStatsGroupBreakdown,
  UserStatsResponse,
} from "./api-types";
import {
  bestOddsBand,
  buildShareText,
  CHART_ORIGIN_LABEL,
  describeAccaContribution,
  describeCurrentStreak,
  describeOddsValue,
  describePickCategory,
  describeStreakRecord,
  filterUserStatsByGroup,
  formatBetAxisLabel,
  formatMonthLabel,
  formatOddsValueHeadline,
  isSmallPickSample,
  formatSignedPoints,
  hasPickInsights,
  oddsBandFor,
} from "./stats-display";

const emptyCategory = { favourite: null, bestWorst: null };

function insights(legs: number): PickInsights {
  return {
    oddsBands: [
      {
        key: "under150",
        label: "Under 1.50",
        legs,
        won: legs,
        lost: 0,
        winRate: legs ? 100 : null,
        impliedWinRate: legs ? 75 : null,
        netPoints: legs * 0.3,
        avgPoints: legs ? 0.3 : null,
      },
    ],
    sides: [],
    months: [],
    streaks: { current: null, longestWin: 0, longestLoss: 0 },
    value: null,
    topWins: [],
    acca: { accasPlayed: 0, accasWon: 0, yourLegsLanded: 0, yourLegLost: 0, onlyYourLegLost: 0 },
    competitions: [],
    betTypes: [],
  };
}

function breakdown(groupId: string, netPoints: number): UserStatsGroupBreakdown {
  return {
    groupId,
    groupName: groupId,
    netPoints,
    legsPlayed: 2,
    settledRounds: 2,
    averagePointsPerLeg: netPoints / 2,
    winRate: 50,
    averageOdds: 2,
    competition: { favourite: `${groupId}-comp`, bestWorst: null },
    market: emptyCategory,
    team: emptyCategory,
    insights: insights(groupId === "a" ? 7 : 1),
  };
}

function chartPoint(roundNumber: number, groupId: string, roundPoints: number, roundPlGbp: number) {
  return {
    roundNumber,
    label: formatBetAxisLabel(roundNumber),
    dateLabel: "1 Sept",
    roundPoints,
    cumulativePoints: 0,
    groupId,
    groupName: groupId,
    accaWon: roundPoints > 0,
    roundPlGbp,
  };
}

const stats: UserStatsResponse = {
  summary: {
    groupCount: 2,
    settledRounds: 4,
    legsPlayed: 4,
    netPoints: 3,
    averagePointsPerLeg: 0.75,
    winRate: 50,
    averageOdds: 2,
    netAccaPlGbp: 5,
  },
  chart: [
    chartPoint(0, "", 0, 0),
    chartPoint(1, "a", 2, 10),
    chartPoint(2, "b", -1, -5),
    chartPoint(3, "a", 1.5, 2.5),
  ],
  groups: [breakdown("a", 3.5), breakdown("b", -0.5)],
  competition: emptyCategory,
  market: emptyCategory,
  team: emptyCategory,
  insights: insights(8),
};

describe("formatBetAxisLabel", () => {
  it("labels the origin and each bet", () => {
    assert.equal(formatBetAxisLabel(0), CHART_ORIGIN_LABEL);
    assert.equal(formatBetAxisLabel(3), "Bet 3");
  });
});

describe("filterUserStatsByGroup", () => {
  it("returns everything for no group or an unknown group", () => {
    assert.equal(filterUserStatsByGroup(stats, null), stats);
    assert.equal(filterUserStatsByGroup(stats, "missing"), stats);
  });

  it("renumbers the chart and uses the group's breakdown", () => {
    const filtered = filterUserStatsByGroup(stats, "a");
    assert.deepEqual(
      filtered.chart.map((p) => [p.label, p.cumulativePoints]),
      [
        ["Start", 0],
        ["Bet 1", 2],
        ["Bet 2", 3.5],
      ]
    );
    assert.equal(filtered.summary.groupCount, 1);
    assert.equal(filtered.summary.netPoints, 3.5);
    assert.equal(filtered.summary.netAccaPlGbp, 12.5);
    assert.equal(filtered.competition.favourite, "a-comp");
    assert.equal(filtered.groups, stats.groups);
    assert.equal(filtered.insights.oddsBands[0]!.legs, 7);
  });
});

describe("buildShareText", () => {
  it("signs points and omits a missing win rate", () => {
    assert.equal(
      buildShareText("Dan", { netPoints: 2.5, legsPlayed: 4, winRate: 50 }),
      "Dan on Tiki Acca\nNet points: +2.50\nLegs: 4\nPick win rate: 50%\nhttps://www.tikiacca.com"
    );
    assert.doesNotMatch(
      buildShareText("Dan", { netPoints: -1, legsPlayed: 1, winRate: null }),
      /win rate/
    );
  });
});

describe("pick insight display", () => {
  it("bands odds with exclusive upper bounds", () => {
    assert.equal(oddsBandFor(1.2), "under150");
    assert.equal(oddsBandFor(1.5), "150to199");
    assert.equal(oddsBandFor(2.99), "200to299");
    assert.equal(oddsBandFor(3), "300plus");
    assert.equal(oddsBandFor(15), "300plus");
  });

  it("formats months and signed points", () => {
    assert.equal(formatMonthLabel("2026-12"), "Dec 2026");
    assert.equal(formatSignedPoints(1.254), "+1.25");
    assert.equal(formatSignedPoints(-0.5), "-0.50");
    assert.equal(formatSignedPoints(0.001), "0.00");
  });

  it("describes beating, matching and trailing the odds", () => {
    const value = (actualWins: number, expectedWins: number): OddsValueInsight => ({
      decidedLegs: 10,
      actualWins,
      expectedWins,
      difference: actualWins - expectedWins,
    });
    assert.match(describeOddsValue(value(7, 5.2)), /beating the bookies by 1\.8/);
    assert.match(describeOddsValue(value(5, 5.2)), /Right on/);
    assert.match(describeOddsValue(value(1, 3)), /^1 pick landed.*2\.0 short/);
  });

  it("describes the current streak", () => {
    assert.equal(
      describeCurrentStreak({ current: null, longestWin: 0, longestLoss: 0 }),
      null
    );
    assert.equal(
      describeCurrentStreak({ current: { kind: "won", length: 3 }, longestWin: 3, longestLoss: 1 }),
      "3 wins in a row"
    );
    assert.equal(
      describeCurrentStreak({ current: { kind: "lost", length: 1 }, longestWin: 3, longestLoss: 1 }),
      "Lost your last pick"
    );
  });

  it("needs two qualifying bands for a best band", () => {
    const one = insights(5);
    assert.equal(bestOddsBand(one), null);
    const two: PickInsights = {
      ...one,
      oddsBands: [
        ...one.oddsBands,
        { ...one.oddsBands[0]!, key: "300plus", label: "3.00+", avgPoints: 1.1 },
      ],
    };
    assert.equal(bestOddsBand(two)?.key, "300plus");
  });

  it("detects whether insights have data", () => {
    assert.equal(hasPickInsights(undefined), false);
    assert.equal(hasPickInsights(insights(0)), false);
    assert.equal(hasPickInsights(insights(2)), true);
  });
});

describe("insight tile copy", () => {
  it("signs the odds-value headline with a true minus", () => {
    const base = { decidedLegs: 10, actualWins: 5, expectedWins: 4 };
    assert.equal(formatOddsValueHeadline({ ...base, difference: 1.04 }), "+1.0 wins");
    assert.equal(formatOddsValueHeadline({ ...base, difference: -0.75 }), "−0.8 wins");
    assert.equal(formatOddsValueHeadline({ ...base, difference: 0 }), "0.0 wins");
  });

  it("describes runs and acca contribution", () => {
    assert.equal(
      describeStreakRecord({ current: null, longestWin: 4, longestLoss: 2 }),
      "Best run: 4 won · Worst: 2 lost"
    );
    const acca = describeAccaContribution({
      accasPlayed: 6,
      accasWon: 1,
      yourLegsLanded: 4,
      yourLegLost: 2,
      onlyYourLegLost: 1,
    });
    assert.equal(acca.headline, "4 of 6 landed");
    assert.equal(
      acca.detail,
      "Your legs came in on 4 of 6 accas, and 1 of the 6 won outright. 1 lost on your leg alone."
    );
  });

  it("describes a competition / bet type row with its sample", () => {
    const row = {
      key: "Premier League",
      label: "Premier League",
      legs: 5,
      won: 3,
      lost: 2,
      winRate: 60,
      avgOdds: 2.1,
      netPoints: 1.4,
      avgPoints: 0.28,
    };
    assert.equal(describePickCategory(row), "5 bets · avg odds 2.10 · 60% won");
    assert.equal(
      describePickCategory({ ...row, legs: 1, won: 0, lost: 0, winRate: null }),
      "1 bet · avg odds 2.10"
    );
    assert.equal(isSmallPickSample(row), false);
    assert.equal(isSmallPickSample({ legs: 2 }), true);
  });
});
