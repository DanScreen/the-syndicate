import type { Leg } from "@prisma/client";
import {
  accaSucceeded,
  ODDS_BANDS,
  SELECTION_SIDE_LABELS,
  formatMonthLabel,
  oddsBandFor,
  type AccaContribution,
  type MonthlyReturn,
  type OddsBandInsight,
  type OddsValueInsight,
  type PickCategoryRow,
  type PickHighlight,
  type PickInsights,
  type PickStreaks,
  type SelectionSideInsight,
  type SelectionSideKey,
} from "@tiki-acca/shared";
import {
  betTypeForLeg,
  legPoints,
  roundAccaDecided,
  roundOutcomes,
  type RoundWithLegs,
} from "./helpers";

/** A performance round the user had legs in, with the group it belongs to. */
export type InsightRound = {
  round: RoundWithLegs;
  groupName: string;
};

type ScoredLeg = {
  leg: Leg;
  points: number;
  groupName: string;
  sortKey: number;
};

const round2 = (n: number) => Number(n.toFixed(2));

function rate(won: number, lost: number): number | null {
  const decided = won + lost;
  return decided > 0 ? Number(((won / decided) * 100).toFixed(1)) : null;
}

/** Home / away / draw / other, from what the pick backed. */
export function selectionSideFor(leg: Pick<Leg, "selectionId" | "selectionLabel" | "homeTeam" | "awayTeam">): SelectionSideKey {
  if (leg.selectionLabel === leg.homeTeam) return "home";
  if (leg.selectionLabel === leg.awayTeam) return "away";
  if (leg.selectionId === "draw" || leg.selectionLabel.toLowerCase() === "draw") {
    return "draw";
  }
  return "other";
}

function scoredLegs(rounds: InsightRound[], userId: string): ScoredLeg[] {
  return rounds.flatMap(({ round, groupName }) =>
    round.legs
      .filter((l) => l.userId === userId && l.outcome !== "pending")
      .map((leg) => ({
        leg,
        points: legPoints(leg, round),
        groupName,
        sortKey: leg.kickoff.getTime(),
      }))
  );
}

function oddsBands(legs: ScoredLeg[]): OddsBandInsight[] {
  return ODDS_BANDS.map((band) => {
    const inBand = legs.filter((s) => oddsBandFor(s.leg.odds) === band.key);
    const won = inBand.filter((s) => s.leg.outcome === "won").length;
    const lost = inBand.filter((s) => s.leg.outcome === "lost").length;
    const decided = inBand.filter(
      (s) => s.leg.outcome === "won" || s.leg.outcome === "lost"
    );
    const netPoints = inBand.reduce((sum, s) => sum + s.points, 0);
    const implied =
      decided.length > 0
        ? Number(
            (
              (decided.reduce((sum, s) => sum + 1 / s.leg.odds, 0) /
                decided.length) *
              100
            ).toFixed(1)
          )
        : null;
    return {
      key: band.key,
      label: band.label,
      legs: inBand.length,
      won,
      lost,
      winRate: rate(won, lost),
      impliedWinRate: implied,
      netPoints: round2(netPoints),
      avgPoints: inBand.length > 0 ? round2(netPoints / inBand.length) : null,
    };
  });
}

function sides(legs: ScoredLeg[]): SelectionSideInsight[] {
  const keys: SelectionSideKey[] = ["home", "away", "draw", "other"];
  return keys.map((key) => {
    const inSide = legs.filter((s) => selectionSideFor(s.leg) === key);
    const won = inSide.filter((s) => s.leg.outcome === "won").length;
    const lost = inSide.filter((s) => s.leg.outcome === "lost").length;
    const netPoints = inSide.reduce((sum, s) => sum + s.points, 0);
    return {
      key,
      label: SELECTION_SIDE_LABELS[key],
      legs: inSide.length,
      winRate: rate(won, lost),
      netPoints: round2(netPoints),
      avgPoints: inSide.length > 0 ? round2(netPoints / inSide.length) : null,
    };
  });
}

function months(legs: ScoredLeg[]): MonthlyReturn[] {
  const byMonth = new Map<string, { legs: number; won: number; lost: number; points: number }>();
  for (const s of legs) {
    const month = s.leg.kickoff.toISOString().slice(0, 7);
    const entry = byMonth.get(month) ?? { legs: 0, won: 0, lost: 0, points: 0 };
    entry.legs += 1;
    if (s.leg.outcome === "won") entry.won += 1;
    if (s.leg.outcome === "lost") entry.lost += 1;
    entry.points += s.points;
    byMonth.set(month, entry);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, e]) => ({
      month,
      label: formatMonthLabel(month),
      legs: e.legs,
      won: e.won,
      lost: e.lost,
      winRate: rate(e.won, e.lost),
      netPoints: round2(e.points),
    }));
}

/** Win / loss runs in kickoff order; voids neither extend nor break a run. */
export function pickStreaks(outcomes: string[]): PickStreaks {
  let longestWin = 0;
  let longestLoss = 0;
  let current: PickStreaks["current"] = null;
  for (const outcome of outcomes) {
    if (outcome !== "won" && outcome !== "lost") continue;
    if (current && current.kind === outcome) {
      current = { kind: outcome, length: current.length + 1 };
    } else {
      current = { kind: outcome, length: 1 };
    }
    if (current.kind === "won") longestWin = Math.max(longestWin, current.length);
    else longestLoss = Math.max(longestLoss, current.length);
  }
  return { current, longestWin, longestLoss };
}

function oddsValue(legs: ScoredLeg[]): OddsValueInsight | null {
  const decided = legs.filter(
    (s) => s.leg.outcome === "won" || s.leg.outcome === "lost"
  );
  if (decided.length === 0) return null;
  const actualWins = decided.filter((s) => s.leg.outcome === "won").length;
  const expectedWins = decided.reduce((sum, s) => sum + 1 / s.leg.odds, 0);
  return {
    decidedLegs: decided.length,
    actualWins,
    expectedWins: round2(expectedWins),
    difference: round2(actualWins - expectedWins),
  };
}

function topWins(legs: ScoredLeg[], count = 3): PickHighlight[] {
  return legs
    .filter((s) => s.leg.outcome === "won")
    .sort((a, b) => b.points - a.points || b.leg.odds - a.leg.odds || b.sortKey - a.sortKey)
    .slice(0, count)
    .map((s) => ({
      odds: s.leg.odds,
      homeTeam: s.leg.homeTeam,
      awayTeam: s.leg.awayTeam,
      marketLabel: s.leg.marketLabel,
      selectionLabel: s.leg.selectionLabel,
      competition: s.leg.competition,
      points: round2(s.points),
      kickoff: s.leg.kickoff.toISOString(),
      groupName: s.groupName,
    }));
}

/**
 * Settled legs grouped by `keyFn`, best average points first. Ties go to the
 * bigger sample, then alphabetical, so the order is stable.
 */
function pickCategories(
  legs: ScoredLeg[],
  keyFn: (leg: Leg) => string | null
): PickCategoryRow[] {
  const byKey = new Map<string, ScoredLeg[]>();
  for (const s of legs) {
    const key = keyFn(s.leg)?.trim();
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), s]);
  }
  return [...byKey.entries()]
    .map(([key, inKey]) => {
      const won = inKey.filter((s) => s.leg.outcome === "won").length;
      const lost = inKey.filter((s) => s.leg.outcome === "lost").length;
      const netPoints = inKey.reduce((sum, s) => sum + s.points, 0);
      return {
        key,
        label: key,
        legs: inKey.length,
        won,
        lost,
        winRate: rate(won, lost),
        avgOdds: round2(inKey.reduce((sum, s) => sum + s.leg.odds, 0) / inKey.length),
        netPoints: round2(netPoints),
        avgPoints: round2(netPoints / inKey.length),
      };
    })
    .sort(
      (a, b) =>
        b.avgPoints - a.avgPoints || b.legs - a.legs || a.label.localeCompare(b.label)
    );
}

function accaContribution(rounds: InsightRound[], userId: string): AccaContribution {
  const result: AccaContribution = {
    accasPlayed: 0,
    accasWon: 0,
    yourLegsLanded: 0,
    yourLegLost: 0,
    onlyYourLegLost: 0,
  };
  for (const { round } of rounds) {
    const mine = round.legs.filter((l) => l.userId === userId);
    if (mine.length === 0 || !roundAccaDecided(round)) continue;
    result.accasPlayed += 1;
    if (accaSucceeded(roundOutcomes(round))) result.accasWon += 1;
    if (mine.every((l) => l.outcome === "won" || l.outcome === "void")) {
      result.yourLegsLanded += 1;
    }
    if (mine.some((l) => l.outcome === "lost")) {
      result.yourLegLost += 1;
      const othersLost = round.legs.some(
        (l) => l.userId !== userId && l.outcome === "lost"
      );
      if (!othersLost) result.onlyYourLegLost += 1;
    }
  }
  return result;
}

/**
 * Insight into a user's pick choices and returns across the given performance
 * rounds (settled, or locked with results). Leg points follow acca scoring:
 * `odds − 1` won, `−1` lost, `0` void.
 */
export function computePickInsights(
  rounds: InsightRound[],
  userId: string
): PickInsights {
  const legs = scoredLegs(rounds, userId);
  const inOrder = [...legs].sort(
    (a, b) => a.sortKey - b.sortKey || a.leg.legIndex - b.leg.legIndex
  );
  return {
    oddsBands: oddsBands(legs),
    sides: sides(legs),
    months: months(legs),
    streaks: pickStreaks(inOrder.map((s) => s.leg.outcome)),
    value: oddsValue(legs),
    topWins: topWins(legs),
    acca: accaContribution(rounds, userId),
    competitions: pickCategories(legs, (l) => l.competition),
    betTypes: pickCategories(legs, betTypeForLeg),
  };
}
