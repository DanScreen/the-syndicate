import { colors } from "@/config";
import { useState } from "react";
import {
  PICK_CATEGORY_MIN_LEGS,
  PICK_CATEGORY_ROWS_SHOWN,
  bestOddsBand,
  describeAccaContribution,
  describeCurrentStreak,
  describeOddsValue,
  describePickCategory,
  describeStreakRecord,
  formatOdds,
  formatOddsValueHeadline,
  formatSignedPoints,
  isSmallPickSample,
  recentMonths,
  type MonthlyReturn,
  type OddsBandInsight,
  type PickCategoryRow,
  type PickInsights as PickInsightsData,
} from "@tiki-acca/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";

function pointsColor(points: number) {
  if (points > 0.005) return colors.success;
  if (points < -0.005) return colors.danger;
  return colors.muted;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={styles.tileValue}>{value}</Text>
      {detail ? <Text style={styles.tileDetail}>{detail}</Text> : null}
    </View>
  );
}

/** Hit-rate bar with a tick for the rate the odds implied (matches web). */
function HitRateMeter({ band }: { band: OddsBandInsight }) {
  return (
    <View style={styles.meterTrack} importantForAccessibility="no-hide-descendants">
      {band.winRate != null ? (
        <View style={[styles.meterFill, { width: `${Math.max(2, band.winRate)}%` }]} />
      ) : null}
      {band.impliedWinRate != null ? (
        <View style={[styles.meterTick, { left: `${band.impliedWinRate}%` }]} />
      ) : null}
    </View>
  );
}

function OddsBands({ insights }: { insights: PickInsightsData }) {
  const best = bestOddsBand(insights);
  const bands = insights.oddsBands.filter((b) => b.legs > 0);
  return (
    <View style={styles.card}>
      <SectionLabel>Picks by odds</SectionLabel>
      <Text style={styles.note}>
        Bar = how often your picks won. Tick = how often the odds said they would.
        {best
          ? ` Your sweet spot: ${best.label} (${formatSignedPoints(best.avgPoints ?? 0)} avg / leg).`
          : ""}
      </Text>
      {bands.map((band) => (
        <View key={band.key} style={styles.bandRow}>
          <View style={styles.rowBetween}>
            <Text style={styles.rowTitle}>{band.label}</Text>
            <Text style={[styles.rowValue, { color: pointsColor(band.netPoints) }]}>
              {formatSignedPoints(band.netPoints)} pts
            </Text>
          </View>
          <Text style={styles.rowMeta}>
            {band.legs} leg{band.legs === 1 ? "" : "s"}
            {band.winRate != null ? ` · ${band.winRate}% won` : ""}
            {band.impliedWinRate != null ? ` · odds said ${band.impliedWinRate}%` : ""}
          </Text>
          <HitRateMeter band={band} />
        </View>
      ))}
    </View>
  );
}

function Sides({ insights }: { insights: PickInsightsData }) {
  const rows = insights.sides.filter((s) => s.legs > 0);
  if (rows.length === 0) return null;
  return (
    <View style={styles.card}>
      <SectionLabel>What you back</SectionLabel>
      {rows.map((side) => (
        <View key={side.key} style={[styles.rowBetween, styles.listRow]}>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>{side.label}</Text>
            <Text style={styles.rowMeta}>
              {side.legs} leg{side.legs === 1 ? "" : "s"}
              {side.winRate != null ? ` · ${side.winRate}% won` : ""}
            </Text>
          </View>
          <Text style={[styles.rowValue, { color: pointsColor(side.avgPoints ?? 0) }]}>
            {side.avgPoints != null ? `${formatSignedPoints(side.avgPoints)} avg` : "—"}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Competitions or bet types, best average points first (matches web `CategoryTable`). */
function CategoryList({ title, rows }: { title: string; rows: PickCategoryRow[] }) {
  const [showAll, setShowAll] = useState(false);
  if (rows.length === 0) return null;
  const shown = showAll ? rows : rows.slice(0, PICK_CATEGORY_ROWS_SHOWN);
  const hidden = rows.length - shown.length;
  const anySmall = shown.some(isSmallPickSample);
  return (
    <View style={styles.card}>
      <SectionLabel>{title}</SectionLabel>
      <Text style={styles.note}>
        Best average points per bet first.
        {anySmall ? ` Faded rows have fewer than ${PICK_CATEGORY_MIN_LEGS} bets.` : ""}
      </Text>
      {shown.map((row) => {
        const small = isSmallPickSample(row);
        return (
          <View
            key={row.key}
            style={[styles.rowBetween, styles.listRow, small && styles.faded]}
            accessible
            accessibilityLabel={`${row.label}: ${formatSignedPoints(row.avgPoints)} average points. ${describePickCategory(row)}`}
          >
            <View style={styles.flex}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {row.label}
              </Text>
              <Text style={styles.rowMeta}>{describePickCategory(row)}</Text>
            </View>
            <Text style={[styles.rowValue, { color: pointsColor(row.avgPoints) }]}>
              {formatSignedPoints(row.avgPoints)} avg
            </Text>
          </View>
        );
      })}
      {hidden > 0 || showAll ? (
        <Pressable
          onPress={() => setShowAll((v) => !v)}
          accessibilityRole="button"
          hitSlop={8}
          style={styles.showAll}
        >
          <Text style={styles.showAllText}>
            {showAll ? "Show fewer" : `Show all ${rows.length}`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Diverging bars from a centre line: right for profit, left for loss. */
function MonthlyReturns({ months }: { months: MonthlyReturn[] }) {
  const shown = recentMonths(months);
  if (shown.length < 2) return null;
  const maxAbs = Math.max(...shown.map((m) => Math.abs(m.netPoints)), 0.01);
  return (
    <View style={styles.card}>
      <SectionLabel>Points by month</SectionLabel>
      <Text style={styles.note}>By kickoff month, last {shown.length} months.</Text>
      {shown.map((m) => {
        const width = `${Math.max(2, (Math.abs(m.netPoints) / maxAbs) * 100)}%` as const;
        const positive = m.netPoints >= 0;
        return (
          <View
            key={m.month}
            style={styles.monthRow}
            accessible
            accessibilityLabel={`${m.label}: ${formatSignedPoints(m.netPoints)} points from ${m.legs} legs`}
          >
            <Text style={styles.monthLabel}>{m.label}</Text>
            <View style={styles.monthBars}>
              <View style={[styles.monthHalf, styles.monthHalfLeft]}>
                {!positive ? (
                  <View style={[styles.monthBar, styles.monthBarLoss, { width }]} />
                ) : null}
              </View>
              <View style={styles.monthAxis} />
              <View style={styles.monthHalf}>
                {positive ? (
                  <View style={[styles.monthBar, styles.monthBarGain, { width }]} />
                ) : null}
              </View>
            </View>
            <Text style={[styles.monthValue, { color: pointsColor(m.netPoints) }]}>
              {formatSignedPoints(m.netPoints)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function TopWins({ insights }: { insights: PickInsightsData }) {
  if (insights.topWins.length === 0) return null;
  return (
    <View style={styles.card}>
      <SectionLabel>Biggest wins</SectionLabel>
      {insights.topWins.map((win) => (
        <View
          key={`${win.kickoff}-${win.selectionLabel}-${win.homeTeam}`}
          style={[styles.rowBetween, styles.listRow]}
        >
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>
              {win.selectionLabel} <Text style={styles.rowMeta}>@ {formatOdds(win.odds)}</Text>
            </Text>
            <Text style={styles.rowMeta} numberOfLines={1}>
              {win.homeTeam} v {win.awayTeam} · {win.marketLabel} · {win.groupName}
            </Text>
          </View>
          <Text style={[styles.rowValue, { color: colors.success }]}>
            {formatSignedPoints(win.points)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Pick-choice and returns insight for Performance — mirrors web `PickInsights`. */
export function PickInsights({ insights }: { insights: PickInsightsData }) {
  const streak = describeCurrentStreak(insights.streaks);
  const { acca, value } = insights;
  const accaTile = acca.accasPlayed > 0 ? describeAccaContribution(acca) : null;

  return (
    <View style={styles.stack}>
      <View>
        <SectionLabel>Your picks in detail</SectionLabel>
        <Text style={styles.note}>
          How your choices have paid off. Points: won = odds − 1, lost = −1, void = 0.
        </Text>
      </View>
      {value ? (
        <Tile
          label="You vs the odds"
          value={formatOddsValueHeadline(value)}
          detail={describeOddsValue(value)}
        />
      ) : null}
      <Tile label="Form" value={streak ?? "—"} detail={describeStreakRecord(insights.streaks)} />
      {accaTile ? (
        <Tile label="Acca contribution" value={accaTile.headline} detail={accaTile.detail} />
      ) : null}
      <OddsBands insights={insights} />
      <Sides insights={insights} />
      <CategoryList title="By competition" rows={insights.competitions ?? []} />
      <CategoryList title="By bet type" rows={insights.betTypes ?? []} />
      <MonthlyReturns months={insights.months} />
      <TopWins insights={insights} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  sectionLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  note: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 14,
    gap: 4,
  },
  tile: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: 12,
  },
  tileLabel: { color: colors.muted, fontSize: 12 },
  tileValue: { color: colors.text, fontSize: 18, fontWeight: "600", marginTop: 4 },
  tileDetail: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  listRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 6 },
  bandRow: { marginTop: 10, gap: 4 },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: "500" },
  rowMeta: { color: colors.muted, fontSize: 12 },
  rowValue: { fontSize: 14, fontWeight: "600" },
  faded: { opacity: 0.55 },
  showAll: { marginTop: 8, alignSelf: "flex-start" },
  showAllText: { color: colors.accent, fontSize: 12, fontWeight: "600" },
  meterTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.border,
    marginTop: 4,
    justifyContent: "center",
  },
  meterFill: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  meterTick: {
    position: "absolute",
    top: -4,
    width: 2,
    height: 16,
    marginLeft: -1,
    borderRadius: 1,
    backgroundColor: colors.text,
  },
  monthRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  monthLabel: { color: colors.muted, fontSize: 12, width: 64 },
  monthBars: { flex: 1, flexDirection: "row", alignItems: "center", height: 16 },
  monthHalf: { flex: 1, height: 16, justifyContent: "center" },
  monthHalfLeft: { alignItems: "flex-end" },
  monthAxis: { width: 1, height: 20, backgroundColor: colors.muted },
  monthBar: { height: 12 },
  monthBarGain: {
    backgroundColor: colors.accent,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
  },
  monthBarLoss: {
    backgroundColor: colors.danger,
    borderTopLeftRadius: 4,
    borderBottomLeftRadius: 4,
  },
  monthValue: { fontSize: 12, fontWeight: "600", width: 52, textAlign: "right" },
});
