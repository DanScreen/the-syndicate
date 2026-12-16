"use client";

import { Avatar } from "@/components/avatar";
import { PointsText } from "@/components/points-text";
import { apiFetcher } from "@/lib/api-client";
import { useLeaderboards } from "@tiki-acca/client";
import {
  copy,
  describeLeaderboardStanding,
  DEFAULT_LEADERBOARD_PERIOD,
  describeSeasonDates,
  LEADERBOARD_PERIOD_OPTIONS,
  type LeaderboardPeriod,
  type PublicGroupLeaderboardRow,
  type PublicPlayerLeaderboardRow,
} from "@tiki-acca/shared";
import Link from "next/link";
import { useState } from "react";

type Board = "players" | "groups";

function rateLabel(rate: number | null): string | null {
  return rate == null ? null : `${Math.round(rate)}% hit rate`;
}

function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-border bg-card p-0.5">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              active ? "bg-accent text-background" : "text-muted hover:text-foreground"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function RankCell({ rank }: { rank: number }) {
  return (
    <span
      className={`w-7 shrink-0 text-center font-semibold tabular-nums ${
        rank === 1 ? "text-warning" : "text-muted"
      }`}
    >
      {rank}
    </span>
  );
}

function PlayerRow({ row }: { row: PublicPlayerLeaderboardRow }) {
  const record = `${row.legsWon}W · ${row.legsLost}L`;
  return (
    <li
      data-testid="leaderboard-player-row"
      className={`flex items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm ${
        row.isMe ? "bg-accent-muted/30" : "bg-card"
      }`}
    >
      <RankCell rank={row.rank} />
      <Avatar
        name={row.name}
        userId={row.userId ?? `hidden-${row.rank}`}
        size="md"
        imageUrl={row.avatarUrl}
      />
      <div className="min-w-0 flex-1">
        <p className={`truncate font-medium ${row.visible ? "" : "text-muted"}`}>
          {row.name}
          {row.isMe ? <span className="ml-1.5 text-xs text-accent">{copy.leaderboards.you}</span> : null}
        </p>
        <p className="text-xs text-muted">
          {[record, rateLabel(row.winRate)].filter(Boolean).join(" · ")}
        </p>
      </div>
      <PointsText points={row.points} className="shrink-0 font-semibold tabular-nums" />
    </li>
  );
}

function GroupRow({ row }: { row: PublicGroupLeaderboardRow }) {
  const record = `${row.accasWon}/${row.accasPlayed} accas landed`;
  const members = row.memberCount === 1 ? "1 member" : `${row.memberCount} members`;
  const name = row.isMine ? (
    <Link href={`/groups/${row.groupId}`} className="hover:underline">
      {row.name}
    </Link>
  ) : (
    row.name
  );
  return (
    <li
      data-testid="leaderboard-group-row"
      className={`flex items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm ${
        row.isMine ? "bg-accent-muted/30" : "bg-card"
      }`}
    >
      <RankCell rank={row.rank} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {name}
          {row.isMine ? (
            <span className="ml-1.5 text-xs text-accent">{copy.leaderboards.yourGroup}</span>
          ) : null}
        </p>
        <p className="text-xs text-muted">
          {[`${members} · run by ${row.ownerFirstName}`, record].join(" · ")}
        </p>
      </div>
      <PointsText points={row.points} className="shrink-0 font-semibold tabular-nums" />
    </li>
  );
}

/** Global player and group boards with a period switch — `/leaderboards`. */
export function PublicLeaderboards() {
  const [period, setPeriod] = useState<LeaderboardPeriod>(DEFAULT_LEADERBOARD_PERIOD);
  const [board, setBoard] = useState<Board>("players");
  const { data, loading, error } = useLeaderboards(apiFetcher, period);

  return (
    <div className="mt-6 space-y-4" data-testid="public-leaderboards">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          label="Leaderboard"
          value={board}
          onChange={setBoard}
          options={[
            { value: "players", label: copy.leaderboards.playersTab },
            { value: "groups", label: copy.leaderboards.groupsTab },
          ]}
        />
        <SegmentedControl
          label="Period"
          value={period}
          onChange={setPeriod}
          options={LEADERBOARD_PERIOD_OPTIONS}
        />
      </div>

      {data ? (
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <p className="text-sm font-semibold text-foreground" data-testid="leaderboard-period">
            {data.periodLabel}
          </p>
          {describeSeasonDates(data) ? (
            <p className="mt-0.5 text-xs text-muted" data-testid="leaderboard-season-dates">
              {describeSeasonDates(data)}
            </p>
          ) : null}
          <p className="mt-0.5 text-sm text-muted" data-testid="leaderboard-standing">
            {describeLeaderboardStanding(data.me, data.totalPlayers)}
          </p>
        </div>
      ) : null}

      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {!data && loading ? <p className="text-sm text-muted">{copy.leaderboards.loading}</p> : null}

      {data ? (
        <section aria-busy={loading} className={loading ? "opacity-60" : undefined}>
          <p className="mb-3 text-xs text-muted">
            {board === "players"
              ? `${copy.leaderboards.playerRule(data.minPlayerLegs)} ${copy.leaderboards.hiddenNote}`
              : copy.leaderboards.groupRule(data.minGroupAccas)}
          </p>
          {board === "players" ? (
            data.players.length === 0 ? (
              <p className="text-sm text-muted">{copy.leaderboards.emptyPlayers}</p>
            ) : (
              <ol className="space-y-2" aria-label="Player leaderboard">
                {data.players.map((row, index) => (
                  <PlayerRow key={row.userId ?? `hidden-${index}`} row={row} />
                ))}
              </ol>
            )
          ) : data.groups.length === 0 ? (
            <p className="text-sm text-muted">{copy.leaderboards.emptyGroups}</p>
          ) : (
            <ol className="space-y-2" aria-label="Group leaderboard">
              {data.groups.map((row) => (
                <GroupRow key={row.groupId} row={row} />
              ))}
            </ol>
          )}
        </section>
      ) : null}
    </div>
  );
}
