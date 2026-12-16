import type {
  AccaContribution,
  MonthlyReturn,
  OddsBandKey,
  OddsValueInsight,
  PickCategoryRow,
  PickInsights,
  PickStreaks,
  SelectionSideKey,
  UserStatsChartPoint,
  UserStatsResponse,
} from "./api-types";

/** X-axis label for the zero point every performance chart starts from. */
export const CHART_ORIGIN_LABEL = "Start";

/** Axis / list label for performance charts — unique per bet (avoids same-day collisions). */
export function formatBetAxisLabel(roundNumber: number): string {
  if (roundNumber === 0) return CHART_ORIGIN_LABEL;
  return `Bet ${roundNumber}`;
}

/**
 * Narrow cross-group performance to one group: summary and categories come from
 * that group's breakdown, and the chart is re-numbered from that group's bets.
 * `groupId: null` returns the all-groups view unchanged.
 */
export function filterUserStatsByGroup(
  stats: UserStatsResponse,
  groupId: string | null
): UserStatsResponse {
  if (!groupId) return stats;

  const group = stats.groups.find((g) => g.groupId === groupId);
  if (!group) return stats;

  const roundPoints = stats.chart.filter(
    (point) => point.roundNumber > 0 && point.groupId === groupId
  );

  let cumulativePoints = 0;
  const chartPoints: UserStatsChartPoint[] = roundPoints.map((point, index) => {
    const roundNumber = index + 1;
    cumulativePoints += point.roundPoints;
    return {
      ...point,
      roundNumber,
      label: formatBetAxisLabel(roundNumber),
      cumulativePoints: Number(cumulativePoints.toFixed(2)),
    };
  });

  const chart: UserStatsChartPoint[] =
    chartPoints.length === 0
      ? []
      : [
          {
            roundNumber: 0,
            label: CHART_ORIGIN_LABEL,
            dateLabel: "",
            roundPoints: 0,
            cumulativePoints: 0,
            groupId: "",
            groupName: "",
            accaWon: false,
            roundPlGbp: 0,
          },
          ...chartPoints,
        ];

  const netAccaPlGbp = roundPoints.reduce((sum, point) => sum + point.roundPlGbp, 0);

  return {
    summary: {
      groupCount: 1,
      settledRounds: group.settledRounds,
      legsPlayed: group.legsPlayed,
      netPoints: group.netPoints,
      averagePointsPerLeg: group.averagePointsPerLeg,
      winRate: group.winRate,
      averageOdds: group.averageOdds,
      netAccaPlGbp: Number(netAccaPlGbp.toFixed(2)),
    },
    chart,
    groups: stats.groups,
    competition: group.competition,
    market: group.market,
    team: group.team,
    insights: group.insights,
  };
}

/** Plain-text performance summary for the share sheet / clipboard. */
export function buildShareText(
  title: string,
  stats: { netPoints: number; legsPlayed: number; winRate: number | null }
): string {
  const lines = [
    `${title} on Tiki Acca`,
    `Net points: ${stats.netPoints >= 0 ? "+" : ""}${stats.netPoints.toFixed(2)}`,
    `Legs: ${stats.legsPlayed}`,
  ];
  if (stats.winRate != null) {
    lines.push(`Pick win rate: ${stats.winRate}%`);
  }
  lines.push("https://www.tikiacca.com");
  return lines.join("\n");
}

/** Odds bands for the "Picks by odds" insight; `max` is exclusive. */
export const ODDS_BANDS: readonly {
  key: OddsBandKey;
  label: string;
  min: number;
  max: number;
}[] = [
  { key: "under150", label: "Under 1.50", min: 0, max: 1.5 },
  { key: "150to199", label: "1.50–1.99", min: 1.5, max: 2 },
  { key: "200to299", label: "2.00–2.99", min: 2, max: 3 },
  { key: "300plus", label: "3.00+", min: 3, max: Number.POSITIVE_INFINITY },
];

export function oddsBandFor(odds: number): OddsBandKey {
  const band = ODDS_BANDS.find((b) => odds >= b.min && odds < b.max);
  return band?.key ?? "300plus";
}

export const SELECTION_SIDE_LABELS: Record<SelectionSideKey, string> = {
  home: "Home team",
  away: "Away team",
  draw: "The draw",
  other: "Other markets",
};

/** "Dec 2026" for a `YYYY-MM` month key. */
export function formatMonthLabel(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  return new Date(Date.UTC(year!, (mon ?? 1) - 1, 1)).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Signed points with two decimals ("+1.25", "-0.50", "0.00"). */
export function formatSignedPoints(points: number): string {
  if (Math.abs(points) < 0.005) return "0.00";
  return `${points > 0 ? "+" : ""}${points.toFixed(2)}`;
}

/** Plain-English verdict on actual wins against the odds. */
export function describeOddsValue(value: OddsValueInsight): string {
  const actual = value.actualWins;
  const expected = value.expectedWins.toFixed(1);
  const picks = actual === 1 ? "pick" : "picks";
  if (Math.abs(value.difference) < 0.5) {
    return `${actual} ${picks} landed; the odds expected ${expected}. Right on the bookies' numbers.`;
  }
  if (value.difference > 0) {
    return `${actual} ${picks} landed; the odds expected ${expected}. You're beating the bookies by ${value.difference.toFixed(1)}.`;
  }
  return `${actual} ${picks} landed; the odds expected ${expected}. ${Math.abs(value.difference).toFixed(1)} short of the bookies' numbers.`;
}

/** Tile headline for You vs the odds: "+1.4 wins" / "−0.8 wins". */
export function formatOddsValueHeadline(value: OddsValueInsight): string {
  const sign = value.difference > 0 ? "+" : value.difference < 0 ? "−" : "";
  return `${sign}${Math.abs(value.difference).toFixed(1)} wins`;
}

/** "Best run: 4 won · Worst: 3 lost" under the Form tile. */
export function describeStreakRecord(streaks: PickStreaks): string {
  return `Best run: ${streaks.longestWin} won · Worst: ${streaks.longestLoss} lost`;
}

/** Acca contribution tile: headline and detail line. */
export function describeAccaContribution(acca: AccaContribution): {
  headline: string;
  detail: string;
} {
  const played = acca.accasPlayed;
  const accas = played === 1 ? "acca" : "accas";
  const lostAlone =
    acca.onlyYourLegLost > 0 ? ` ${acca.onlyYourLegLost} lost on your leg alone.` : "";
  return {
    headline: `${acca.yourLegsLanded} of ${played} landed`,
    detail: `Your legs came in on ${acca.yourLegsLanded} of ${played} ${accas}, and ${acca.accasWon} of the ${played} won outright.${lostAlone}`,
  };
}

/** "3 wins in a row" / "2 losses in a row", or null before any result. */
export function describeCurrentStreak(streaks: PickStreaks): string | null {
  const current = streaks.current;
  if (!current) return null;
  if (current.kind === "won") {
    return current.length === 1 ? "Won your last pick" : `${current.length} wins in a row`;
  }
  return current.length === 1 ? "Lost your last pick" : `${current.length} losses in a row`;
}

/** The odds band with the best average points (min 3 legs), for a headline tip. */
export function bestOddsBand(insights: PickInsights, minLegs = 3) {
  const eligible = insights.oddsBands.filter(
    (b) => b.legs >= minLegs && b.avgPoints != null
  );
  if (eligible.length < 2) return null;
  return [...eligible].sort((a, b) => (b.avgPoints ?? 0) - (a.avgPoints ?? 0))[0]!;
}

/** Rows with fewer settled bets than this are flagged as a small sample. */
export const PICK_CATEGORY_MIN_LEGS = 3;

/** Rows shown before "Show all" in the competition / bet type tables. */
export const PICK_CATEGORY_ROWS_SHOWN = 6;

/** True when a category's average rests on too few bets to read much into. */
export function isSmallPickSample(row: Pick<PickCategoryRow, "legs">): boolean {
  return row.legs < PICK_CATEGORY_MIN_LEGS;
}

/** "5 bets · avg odds 2.10 · 60% won" — context line for a category row. */
export function describePickCategory(row: PickCategoryRow): string {
  const parts = [
    `${row.legs} bet${row.legs === 1 ? "" : "s"}`,
    `avg odds ${row.avgOdds.toFixed(2)}`,
  ];
  if (row.winRate != null) parts.push(`${row.winRate}% won`);
  return parts.join(" · ");
}

/** Most recent `count` months, oldest first, for compact charts. */
export function recentMonths(months: MonthlyReturn[], count = 6): MonthlyReturn[] {
  return months.slice(-count);
}

/** True when there is enough settled history to show the insights section. */
export function hasPickInsights(insights: PickInsights | undefined): insights is PickInsights {
  if (!insights) return false;
  return insights.oddsBands.some((b) => b.legs > 0);
}
