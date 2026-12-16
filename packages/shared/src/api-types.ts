import type { AccaBookmakerRanking } from "./acca";
import type { RoundMessageDto } from "./chat";
import type { Fixture, LeaderboardEntry, Market, RoundStatus } from "./types";

export type AuthUser = {
  id: string;
  firstName: string;
  lastName: string;
  /** Full display name (`firstName lastName`). */
  name: string;
  email: string;
  /**
   * False until the user confirms their address. Optional because older
   * clients stored users before this existed — treat missing as unknown and
   * re-check via `GET /api/auth/verify-email/status`.
   */
  emailVerified?: boolean;
};

export type EmailVerificationStatus = {
  email: string;
  emailVerified: boolean;
};

export type MobileSignInResponse = {
  token: string;
  user: AuthUser;
};

export type GroupSummaryYourLeg = {
  selectionLabel: string;
  marketLabel: string;
  homeTeam: string;
  awayTeam: string;
  odds: number;
  outcome: string;
};

/** One submitted leg on the group's active round (open or locked betslip). */
export type GroupSummaryActiveLeg = {
  userId: string;
  userName: string;
  /** Site-relative profile picture URL, or null for initials. */
  userAvatarUrl?: string | null;
  selectionLabel: string;
  marketLabel: string;
  homeTeam: string;
  awayTeam: string;
  odds: number;
  outcome: string;
};

export type GroupSummaryActiveBet = {
  id: string;
  betNumber: number | null;
  status: RoundStatus;
  combinedOdds: number | null;
  legsPerMember: number;
  unlimitedLegs: boolean;
  submittedLegCount: number;
  requiredLegCount: number;
  yourLegCount: number;
  resolvedLegCount: number;
  firstKickoff: string | null;
};

export type GroupSummary = {
  id: string;
  name: string;
  inviteCode: string;
  role: string;
  memberCount: number;
  status: string;
  ownerName: string;
  /** Group default — legs each member submits on new rounds. */
  legsPerMember: number;
  maxActiveBets: number;
  activeBetCount: number;
  /** Compact summaries for every open/locked bet on multi-bet group cards. */
  activeBets: GroupSummaryActiveBet[];
  /** Group acca points (combined-odds scoring on wins). */
  groupPoints: number;
  /** This member's leg points in the group. */
  points: number;
  activeRound: {
    id: string;
    betNumber: number | null;
    status: RoundStatus;
    combinedOdds: number | null;
    legsPerMember: number;
  } | null;
  /** All submitted legs on the active round (current betslip). */
  activeLegs: GroupSummaryActiveLeg[];
  /** Member's first / primary leg in the active round, if any submitted. */
  yourLeg: GroupSummaryYourLeg | null;
  /** How many legs this member has submitted in the active round. */
  yourLegCount: number;
  unreadMessageCount: number;
};

export type GroupsListResponse = {
  groups: GroupSummary[];
};

export type GroupMember = {
  id: string;
  name: string;
  /** Site-relative profile picture URL, or null for initials. */
  avatarUrl?: string | null;
  role: string;
};

export type GroupLeg = {
  id: string;
  /** `avatarUrl` is the site-relative profile picture, or null for initials. */
  user: { id: string; name: string; avatarUrl?: string | null };
  legIndex?: number;
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoff: string;
  marketType: string;
  selectionLabel: string;
  marketLabel: string;
  odds: number;
  bookmakerName: string;
  outcome: string;
  pointsAwarded: number;
};

export type GroupLeaderboardEntry = LeaderboardEntry & {
  role?: string;
};

export type BetslipLinks = {
  primaryLink: string | null;
  primaryBookmakerId: string | null;
  primaryLinkQuality?: "deeplink" | "hub" | null;
  primaryHasAllLegLinks?: boolean;
  legLinks: {
    legId: string;
    userName?: string;
    selectionLabel?: string;
    fixtureLabel?: string;
    url: string | null;
    linkQuality?: "deeplink" | "hub" | null;
  }[];
};

export type HistoryLeg = {
  id: string;
  fixtureId: string;
  user: { id: string; name: string };
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoff: string;
  selectionLabel: string;
  marketLabel: string;
  marketType: string;
  odds: number;
  bookmakerName: string;
  outcome: string;
  pointsAwarded: number;
};

export type HistoryRound = {
  id: string;
  status: string;
  combinedOdds: number | null;
  lockedAt: string | null;
  settledAt: string | null;
  createdAt: string;
  legs: HistoryLeg[];
};

export type GroupHistoryResponse = {
  rounds: HistoryRound[];
};

export type ActiveRound = {
  id: string;
  betNumber: number | null;
  status: RoundStatus;
  legsPerMember: number;
  /** Solo round: quota is SOLO_MAX_LEGS and the member can lock manually. */
  unlimitedLegs: boolean;
  combinedOdds: number | null;
  bestBookmakerId: string | null;
  legs: GroupLeg[];
  accaBookmakerRankings?: AccaBookmakerRanking[] | null;
  betslipLink: string | null;
  betslipLinks: BetslipLinks | null;
  createdAt: string;
  lockedAt?: string | null;
  /** Set while a locked bet is reopened so a void (postponed…) pick can be swapped. */
  reopenedAt?: string | null;
};

export type GroupDetailResponse = {
  group: {
    id: string;
    name: string;
    inviteCode: string;
    status: string;
    legsPerMember: number;
    maxActiveBets: number;
    owner: { id: string; name: string };
    memberCount: number;
    unreadMessageCount: number;
    members: GroupMember[];
  };
  leaderboard: GroupLeaderboardEntry[];
  activeRound: ActiveRound | null;
  activeRounds: ActiveRound[];
  betslipLink: string | null;
  betslipLinks: BetslipLinks | null;
  /** Latest pick announcement per active leg, for mirrored reactions. */
  legAnnouncements: RoundMessageDto[];
  isOwner: boolean;
  /** The latest HISTORY_PAGE_SIZE settled bets, newest first. */
  recentRounds: HistoryRound[];
  /** All settled bets in the group, so the Bet tab knows whether to offer "Show more". */
  settledRoundCount: number;
};

export type CompetitionOption = {
  id: string;
  name: string;
};

export type CompetitionsResponse = {
  competitions: CompetitionOption[];
};

export type FixturesResponse = {
  fixtures: Fixture[];
  source?: string;
  oddsConfigured?: boolean;
  competitionId: string;
};

export type MarketTierOption = {
  id: string;
  label: string;
  description: string;
  credits?: number;
};

export type FixtureMarketsResponse = {
  markets: Market[];
  tier: string;
  tiers: MarketTierOption[];
};

export type GroupStatsSummary = {
  totalRounds: number;
  totalBets: number;
  averageLegOdds: number | null;
  averageAccaOdds: number | null;
  netGroupPoints: number;
  netAccaPlGbp: number;
  winRate: number | null;
};

export type GroupStatsChartPoint = {
  roundNumber: number;
  roundId: string;
  /** Unique X-axis category, e.g. "Bet 3" or "Start". */
  label: string;
  /** Settlement date for tooltips; empty at origin. */
  dateLabel: string;
  roundPoints: number;
  cumulativePoints: number;
};

export type MemberSeries = {
  userId: string;
  name: string;
};

/** One X-axis point on the per-member chart; each member's cumulative points is keyed by userId. */
export type MemberChartPoint = {
  roundNumber: number;
  label: string;
  dateLabel: string;
  [userId: string]: number | string;
};

export type GroupStatsResponse = {
  summary: GroupStatsSummary;
  chart: GroupStatsChartPoint[];
  members: MemberSeries[];
  memberChart: MemberChartPoint[];
};

export type UserStatsSummary = {
  groupCount: number;
  settledRounds: number;
  legsPlayed: number;
  netPoints: number;
  averagePointsPerLeg: number | null;
  /** Individual pick win rate: won / (won + lost), voids excluded. */
  winRate: number | null;
  averageOdds: number | null;
  netAccaPlGbp: number;
};

export type CategoryInsight = {
  key: string;
  avgPoints: number;
  legs: number;
  netPoints: number;
};

export type BestWorstInsight = {
  best: CategoryInsight;
  worst: CategoryInsight;
};

export type UserCategoryStats = {
  favourite: string | null;
  bestWorst: BestWorstInsight | null;
};

export type UserStatsGroupBreakdown = {
  groupId: string;
  groupName: string;
  netPoints: number;
  legsPlayed: number;
  settledRounds: number;
  averagePointsPerLeg: number | null;
  winRate: number | null;
  averageOdds: number | null;
  competition: UserCategoryStats;
  market: UserCategoryStats;
  team: UserCategoryStats;
  insights: PickInsights;
};

/** Odds band a pick falls in — see `ODDS_BANDS` in stats-display. */
export type OddsBandKey = "under150" | "150to199" | "200to299" | "300plus";

/** How picks in one odds band have done. Rates are percentages (0–100). */
export type OddsBandInsight = {
  key: OddsBandKey;
  label: string;
  /** Settled legs in the band (won, lost or void). */
  legs: number;
  won: number;
  lost: number;
  /** won / (won + lost); null when nothing decided. */
  winRate: number | null;
  /** Average bookmaker-implied chance (1 / odds) of the decided legs. */
  impliedWinRate: number | null;
  netPoints: number;
  avgPoints: number | null;
};

export type SelectionSideKey = "home" | "away" | "draw" | "other";

/** Picks split by what was backed: home team, away team, the draw, or another market. */
export type SelectionSideInsight = {
  key: SelectionSideKey;
  label: string;
  legs: number;
  winRate: number | null;
  netPoints: number;
  avgPoints: number | null;
};

/** Points and hit rate for one calendar month (by kickoff, UTC). */
export type MonthlyReturn = {
  /** `YYYY-MM`. */
  month: string;
  label: string;
  legs: number;
  won: number;
  lost: number;
  winRate: number | null;
  netPoints: number;
};

export type PickStreaks = {
  /** Run the latest decided picks are on (voids skipped); null before any result. */
  current: { kind: "won" | "lost"; length: number } | null;
  longestWin: number;
  longestLoss: number;
};

/** Actual wins against the wins the odds predicted (sum of 1 / odds). */
export type OddsValueInsight = {
  decidedLegs: number;
  actualWins: number;
  expectedWins: number;
  /** actualWins − expectedWins: positive = beating the bookmaker. */
  difference: number;
};

export type PickHighlight = {
  odds: number;
  homeTeam: string;
  awayTeam: string;
  marketLabel: string;
  selectionLabel: string;
  competition: string;
  points: number;
  /** ISO kickoff. */
  kickoff: string;
  groupName: string;
};

/** How your picks shaped the group accas you were in. */
export type AccaContribution = {
  /** Decided accas (won, or busted) you had a leg in. */
  accasPlayed: number;
  accasWon: number;
  /** Accas where every one of your legs won or was void. */
  yourLegsLanded: number;
  /** Lost accas where one of your legs lost. */
  yourLegLost: number;
  /** Lost accas where yours were the only losing legs. */
  onlyYourLegLost: number;
};

/**
 * One competition or bet type the user has picked in. Sorted by `avgPoints`
 * (best first); `legs` and `avgOdds` say how much weight the average carries.
 */
export type PickCategoryRow = {
  key: string;
  label: string;
  /** Settled legs (won, lost or void). */
  legs: number;
  won: number;
  lost: number;
  /** won / (won + lost); null when nothing decided. */
  winRate: number | null;
  /** Mean decimal odds of the settled legs. */
  avgOdds: number;
  netPoints: number;
  avgPoints: number;
};

/** Insight into pick choices and returns, for Performance. */
export type PickInsights = {
  oddsBands: OddsBandInsight[];
  sides: SelectionSideInsight[];
  /** Oldest first. */
  months: MonthlyReturn[];
  streaks: PickStreaks;
  value: OddsValueInsight | null;
  /** Up to three biggest winning picks by points. */
  topWins: PickHighlight[];
  acca: AccaContribution;
  /** By competition, best average points first. */
  competitions: PickCategoryRow[];
  /** By bet type (market family), best average points first. */
  betTypes: PickCategoryRow[];
};

export type UserStatsChartPoint = {
  roundNumber: number;
  label: string;
  dateLabel: string;
  roundPoints: number;
  cumulativePoints: number;
  groupId: string;
  groupName: string;
  accaWon: boolean;
  roundPlGbp: number;
};

/** `PUT` / `DELETE /api/user/avatar`. */
export type AvatarResponse = { avatarUrl: string | null };

export type UserStatsResponse = {
  summary: UserStatsSummary;
  chart: UserStatsChartPoint[];
  groups: UserStatsGroupBreakdown[];
  competition: UserCategoryStats;
  market: UserCategoryStats;
  team: UserCategoryStats;
  insights: PickInsights;
};

export type LegHighlight = {
  odds: number;
  homeTeam: string;
  awayTeam: string;
  marketLabel: string;
  selectionLabel: string;
  competition: string;
};

export type MemberStatsSummary = {
  netPoints: number;
  /** Average points per settled individual leg (won/lost/void). */
  averagePointsPerLeg: number | null;
  legsPlayed: number;
  /** Individual pick win rate: won / (won + lost), voids excluded. */
  winRate: number | null;
  averageOdds: number | null;
  bestLeg: LegHighlight | null;
  worstLeg: LegHighlight | null;
};

export type MemberCategoryStats = UserCategoryStats;

export type MemberStatsChartPoint = {
  roundNumber: number;
  label: string;
  dateLabel: string;
  roundPoints: number;
  cumulativePoints: number;
};

export type MemberStatsResponse = {
  userId: string;
  name: string;
  summary: MemberStatsSummary;
  chart: MemberStatsChartPoint[];
  competition: MemberCategoryStats;
  market: MemberCategoryStats;
  team: MemberCategoryStats;
};

export type BlockedMember = {
  userId: string;
  name: string;
};

export type BlockedMembersResponse = {
  blocks: BlockedMember[];
};

export type LeaderboardPeriod = "season" | "month" | "all";

export type PublicPlayerLeaderboardRow = {
  rank: number;
  /** Null when the player is hidden from public leaderboards (except your own row). */
  userId: string | null;
  name: string;
  avatarUrl: string | null;
  points: number;
  legsWon: number;
  legsLost: number;
  legs: number;
  winRate: number | null;
  isMe: boolean;
  /** False when the player opted out: shown as "Player #N". */
  visible: boolean;
};

export type PublicGroupLeaderboardRow = {
  rank: number;
  groupId: string;
  name: string;
  ownerFirstName: string;
  memberCount: number;
  points: number;
  accasPlayed: number;
  accasWon: number;
  winRate: number | null;
  isMine: boolean;
};

/** Your standing on the boards; null rank while under the minimum. */
export type LeaderboardMe = {
  playerRank: number | null;
  playerPoints: number;
  playerLegs: number;
  /** Settled legs still needed to qualify for the player board. */
  legsNeeded: number;
  showOnLeaderboards: boolean;
};

/** `GET /api/leaderboards?period=all|season|month` (default all). */
export type LeaderboardsResponse = {
  period: LeaderboardPeriod;
  /** e.g. "2026–27 Season", "December 2026", "All time". */
  periodLabel: string;
  /** ISO window start (null for all time). */
  from: string | null;
  /** ISO window end (exclusive; null for open-ended). */
  to: string | null;
  minPlayerLegs: number;
  minGroupAccas: number;
  totalPlayers: number;
  totalGroups: number;
  players: PublicPlayerLeaderboardRow[];
  groups: PublicGroupLeaderboardRow[];
  me: LeaderboardMe;
  generatedAt: string;
};

/** `PATCH /api/user`. */
export type UpdateUserResponse = { showOnLeaderboards: boolean };
