"use client";

import {
  BRAND_COLORS,
  bestOddsBand,
  describeAccaContribution,
  describeCurrentStreak,
  describeOddsValue,
  describeStreakRecord,
  formatOdds,
  formatOddsValueHeadline,
  formatSignedPoints,
  recentMonths,
  type MonthlyReturn,
  type OddsBandInsight,
  type PickInsights as PickInsightsData,
} from "@tiki-acca/shared";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-medium uppercase tracking-wide text-muted">{children}</p>
  );
}

function Tile({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
      {detail ? <p className="mt-1 text-xs leading-snug text-muted">{detail}</p> : null}
    </div>
  );
}

function pointsClass(points: number): string {
  if (points > 0.005) return "text-success";
  if (points < -0.005) return "text-danger";
  return "text-muted";
}

/** Hit-rate bar with a tick for the rate the odds implied. */
function HitRateMeter({ band }: { band: OddsBandInsight }) {
  if (band.winRate == null) {
    return <div className="h-2 rounded-full bg-border" aria-hidden />;
  }
  return (
    <div className="relative h-2 rounded-full bg-border" aria-hidden>
      <div
        className="h-2 rounded-full bg-accent"
        style={{ width: `${Math.max(2, band.winRate)}%` }}
      />
      {band.impliedWinRate != null ? (
        <div
          className="absolute -top-1 h-4 w-0.5 rounded bg-foreground"
          style={{ left: `calc(${band.impliedWinRate}% - 1px)` }}
        />
      ) : null}
    </div>
  );
}

function OddsBands({ insights }: { insights: PickInsightsData }) {
  const best = bestOddsBand(insights);
  const bands = insights.oddsBands.filter((b) => b.legs > 0);
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <SectionLabel>Picks by odds</SectionLabel>
      <p className="mt-1 text-xs text-muted">
        Bar = how often your picks won. Tick = how often the odds said they would.
        {best ? (
          <>
            {" "}
            Your sweet spot: <span className="text-foreground">{best.label}</span> (
            {formatSignedPoints(best.avgPoints ?? 0)} avg / leg).
          </>
        ) : null}
      </p>
      <ul className="mt-3 space-y-3">
        {bands.map((band) => (
          <li key={band.key} className="text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{band.label}</span>
              <span className="text-xs text-muted">
                {band.legs} leg{band.legs === 1 ? "" : "s"}
                {band.winRate != null ? ` · ${band.winRate}% won` : ""}
                {band.impliedWinRate != null ? ` · odds said ${band.impliedWinRate}%` : ""}
                {" · "}
                <span className={pointsClass(band.netPoints)}>
                  {formatSignedPoints(band.netPoints)} pts
                </span>
              </span>
            </div>
            <div className="mt-1.5">
              <HitRateMeter band={band} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Sides({ insights }: { insights: PickInsightsData }) {
  const rows = insights.sides.filter((s) => s.legs > 0);
  if (rows.length === 0) return null;
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <SectionLabel>What you back</SectionLabel>
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="pb-2 font-normal">Pick</th>
            <th className="pb-2 text-right font-normal">Legs</th>
            <th className="pb-2 text-right font-normal">Won</th>
            <th className="pb-2 text-right font-normal">Avg pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((side) => (
            <tr key={side.key} className="border-t border-border">
              <td className="py-2">{side.label}</td>
              <td className="py-2 text-right tabular-nums">{side.legs}</td>
              <td className="py-2 text-right tabular-nums">
                {side.winRate != null ? `${side.winRate}%` : "—"}
              </td>
              <td
                className={`py-2 text-right tabular-nums ${pointsClass(side.avgPoints ?? 0)}`}
              >
                {side.avgPoints != null ? formatSignedPoints(side.avgPoints) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MonthTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: MonthlyReturn }[];
}) {
  if (!active || !payload?.length) return null;
  const month = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">{month.label}</p>
      <p className={pointsClass(month.netPoints)}>{formatSignedPoints(month.netPoints)} pts</p>
      <p className="text-xs text-muted">
        {month.legs} leg{month.legs === 1 ? "" : "s"}
        {month.winRate != null ? ` · ${month.winRate}% won` : ""}
      </p>
    </div>
  );
}

function MonthlyReturns({ months }: { months: MonthlyReturn[] }) {
  const shown = recentMonths(months);
  if (shown.length < 2) return null;
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <SectionLabel>Points by month</SectionLabel>
      <p className="mt-1 text-xs text-muted">By kickoff month, last {shown.length} months.</p>
      <div className="mt-3 h-44 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={shown} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={BRAND_COLORS.border} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: BRAND_COLORS.muted, fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              tick={{ fill: BRAND_COLORS.muted, fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={36}
            />
            <ReferenceLine y={0} stroke={BRAND_COLORS.muted} />
            <Tooltip content={<MonthTooltip />} cursor={{ fill: BRAND_COLORS.border, opacity: 0.4 }} />
            <Bar dataKey="netPoints" maxBarSize={24} radius={[4, 4, 0, 0]}>
              {shown.map((m) => (
                <Cell
                  key={m.month}
                  fill={m.netPoints >= 0 ? BRAND_COLORS.accent : BRAND_COLORS.danger}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Points by month</caption>
        <thead>
          <tr>
            <th>Month</th>
            <th>Points</th>
            <th>Legs</th>
            <th>Won</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((m) => (
            <tr key={m.month}>
              <td>{m.label}</td>
              <td>{formatSignedPoints(m.netPoints)}</td>
              <td>{m.legs}</td>
              <td>{m.winRate != null ? `${m.winRate}%` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TopWins({ insights }: { insights: PickInsightsData }) {
  if (insights.topWins.length === 0) return null;
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <SectionLabel>Biggest wins</SectionLabel>
      <ol className="mt-3 space-y-2">
        {insights.topWins.map((win) => (
          <li
            key={`${win.kickoff}-${win.selectionLabel}-${win.homeTeam}`}
            className="flex items-start justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm"
          >
            <div className="min-w-0">
              <p className="font-medium">
                {win.selectionLabel}{" "}
                <span className="text-muted">@ {formatOdds(win.odds)}</span>
              </p>
              <p className="truncate text-xs text-muted">
                {win.homeTeam} v {win.awayTeam} · {win.marketLabel} · {win.groupName}
              </p>
            </div>
            <span className="shrink-0 font-semibold text-success">
              {formatSignedPoints(win.points)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Pick-choice and returns insight for Performance (all groups or one). */
export function PickInsights({ insights }: { insights: PickInsightsData }) {
  const streak = describeCurrentStreak(insights.streaks);
  const { acca, value } = insights;
  const accaTile = acca.accasPlayed > 0 ? describeAccaContribution(acca) : null;

  return (
    <div className="space-y-3" data-testid="pick-insights">
      <div>
        <SectionLabel>Your picks in detail</SectionLabel>
        <p className="mt-1 text-xs text-muted">
          How your choices have paid off. Points: won = odds − 1, lost = −1, void = 0.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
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
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <OddsBands insights={insights} />
        <Sides insights={insights} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <MonthlyReturns months={insights.months} />
        <TopWins insights={insights} />
      </div>
    </div>
  );
}
