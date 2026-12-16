import { requireSession } from "@/lib/api-auth";
import { serialized } from "@/lib/api-response";
import {
  getLeaderboardStandings,
  leaderboardsForViewer,
} from "@/lib/leaderboards/compute-public-leaderboards";
import { prisma } from "@tiki-acca/database";
import {
  leaderboardPeriodSchema,
  type LeaderboardsResponse,
} from "@tiki-acca/shared";
import { NextResponse } from "next/server";

/**
 * Public player + group leaderboards for any signed-in user.
 * `?period=season|month|all` (default season). Computed on read from
 * performance rounds in the window; cached for a minute per instance.
 */
export async function GET(request: Request) {
  const { session, error } = await requireSession();
  if (error) return error;
  const userId = session!.user!.id;

  const parsedPeriod = leaderboardPeriodSchema.safeParse(
    new URL(request.url).searchParams.get("period") ?? undefined
  );
  if (!parsedPeriod.success) {
    return NextResponse.json({ error: "Unknown period" }, { status: 400 });
  }

  const now = new Date();
  const [standings, viewer] = await Promise.all([
    getLeaderboardStandings(parsedPeriod.data, now),
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        showOnLeaderboards: true,
        memberships: { select: { groupId: true } },
      },
    }),
  ]);

  const body = leaderboardsForViewer(
    standings,
    {
      userId,
      groupIds: viewer?.memberships.map((m) => m.groupId) ?? [],
      showOnLeaderboards: viewer?.showOnLeaderboards ?? true,
    },
    now
  );

  return NextResponse.json(serialized(body) satisfies LeaderboardsResponse);
}
