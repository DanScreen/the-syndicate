import { useApiFetcher } from "@/api/use-api-fetcher";
import { Avatar } from "@/components/avatar";
import { ErrorText, Screen, Subtitle, Title } from "@/components/ui";
import { colors } from "@/config";
import { useLeaderboards } from "@tiki-acca/client";
import {
  copy,
  describeLeaderboardStanding,
  formatLegPoints,
  DEFAULT_LEADERBOARD_PERIOD,
  describeSeasonDates,
  LEADERBOARD_PERIOD_OPTIONS,
  type LeaderboardPeriod,
  type PublicGroupLeaderboardRow,
  type PublicPlayerLeaderboardRow,
} from "@tiki-acca/shared";
import { router } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

type Board = "players" | "groups";

const BOARD_OPTIONS: readonly { value: Board; label: string }[] = [
  { value: "players", label: copy.leaderboards.playersTab },
  { value: "groups", label: copy.leaderboards.groupsTab },
];

function pointsColor(points: number) {
  if (points > 0.005) return colors.success;
  if (points < -0.005) return colors.danger;
  return colors.muted;
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.segmented} accessibilityRole="radiogroup">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Rank({ rank }: { rank: number }) {
  return <Text style={[styles.rank, rank === 1 && styles.rankFirst]}>{rank}</Text>;
}

function PlayerRow({ row }: { row: PublicPlayerLeaderboardRow }) {
  const rate = row.winRate != null ? ` · ${Math.round(row.winRate)}% hit rate` : "";
  return (
    <View style={[styles.row, row.isMe && styles.rowMine]}>
      <Rank rank={row.rank} />
      <Avatar name={row.name} userId={row.userId ?? `hidden-${row.rank}`} size={34} imageUrl={row.avatarUrl} />
      <View style={styles.rowText}>
        <Text style={[styles.name, !row.visible && styles.nameHidden]} numberOfLines={1}>
          {row.name}
          {row.isMe ? <Text style={styles.tag}>  {copy.leaderboards.you}</Text> : null}
        </Text>
        <Text style={styles.meta}>
          {row.legsWon}W · {row.legsLost}L{rate}
        </Text>
      </View>
      <Text style={[styles.points, { color: pointsColor(row.points) }]}>
        {formatLegPoints(row.points)}
      </Text>
    </View>
  );
}

function GroupRow({ row }: { row: PublicGroupLeaderboardRow }) {
  const members = row.memberCount === 1 ? "1 member" : `${row.memberCount} members`;
  const content = (
    <>
      <Rank rank={row.rank} />
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>
          {row.name}
          {row.isMine ? <Text style={styles.tag}>  {copy.leaderboards.yourGroup}</Text> : null}
        </Text>
        <Text style={styles.meta} numberOfLines={2}>
          {members} · run by {row.ownerFirstName} · {row.accasWon}/{row.accasPlayed} accas landed
        </Text>
      </View>
      <Text style={[styles.points, { color: pointsColor(row.points) }]}>
        {formatLegPoints(row.points)}
      </Text>
    </>
  );
  if (!row.isMine) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(`/(main)/groups/${row.groupId}`)}
      style={[styles.row, styles.rowMine]}
    >
      {content}
    </Pressable>
  );
}

/** Global player and group boards — mirrors web `/leaderboards`. */
export default function LeaderboardsScreen() {
  const fetcher = useApiFetcher();
  const [period, setPeriod] = useState<LeaderboardPeriod>(DEFAULT_LEADERBOARD_PERIOD);
  const [board, setBoard] = useState<Board>("players");
  const { data, loading, error, reload } = useLeaderboards(fetcher, period);

  return (
    <Screen>
      <Title>{copy.leaderboards.title}</Title>
      <Subtitle>{copy.leaderboards.subtitle}</Subtitle>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading && !!data}
            onRefresh={reload}
            tintColor={colors.accent}
          />
        }
      >
        <Segmented value={board} options={BOARD_OPTIONS} onChange={setBoard} />
        <Segmented value={period} options={LEADERBOARD_PERIOD_OPTIONS} onChange={setPeriod} />

        {data ? (
          <View style={styles.standing}>
            <Text style={styles.standingTitle}>{data.periodLabel}</Text>
            {describeSeasonDates(data) ? (
              <Text style={styles.seasonDates}>{describeSeasonDates(data)}</Text>
            ) : null}
            <Text style={styles.meta}>
              {describeLeaderboardStanding(data.me, data.totalPlayers)}
            </Text>
          </View>
        ) : null}

        <ErrorText message={error} />
        {!data && loading ? <ActivityIndicator color={colors.accent} /> : null}

        {data ? (
          <View style={[styles.list, loading && styles.listLoading]}>
            <Text style={styles.rule}>
              {board === "players"
                ? `${copy.leaderboards.playerRule(data.minPlayerLegs)} ${copy.leaderboards.hiddenNote}`
                : copy.leaderboards.groupRule(data.minGroupAccas)}
            </Text>
            {board === "players" ? (
              data.players.length === 0 ? (
                <Text style={styles.meta}>{copy.leaderboards.emptyPlayers}</Text>
              ) : (
                data.players.map((row, index) => (
                  <PlayerRow key={row.userId ?? `hidden-${index}`} row={row} />
                ))
              )
            ) : data.groups.length === 0 ? (
              <Text style={styles.meta}>{copy.leaderboards.emptyGroups}</Text>
            ) : (
              data.groups.map((row) => <GroupRow key={row.groupId} row={row} />)
            )}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { gap: 12, paddingBottom: 40 },
  segmented: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 10,
    padding: 2,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 8,
  },
  segmentActive: { backgroundColor: colors.accent },
  segmentText: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  segmentTextActive: { color: colors.onAccent },
  standing: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 12,
    gap: 2,
  },
  standingTitle: { color: colors.text, fontSize: 14, fontWeight: "600" },
  seasonDates: { color: colors.muted, fontSize: 12, marginTop: 2 },
  list: { gap: 8 },
  listLoading: { opacity: 0.6 },
  rule: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowMine: { backgroundColor: colors.accentMuted },
  rank: {
    width: 26,
    textAlign: "center",
    color: colors.muted,
    fontSize: 14,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  rankFirst: { color: colors.warning },
  rowText: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 14, fontWeight: "500" },
  nameHidden: { color: colors.muted },
  tag: { color: colors.accent, fontSize: 12 },
  meta: { color: colors.muted, fontSize: 12 },
  points: { fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
