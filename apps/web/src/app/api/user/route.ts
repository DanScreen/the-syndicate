import { anonymiseAccount } from "@/lib/account-removal";
import { requireSession } from "@/lib/api-auth";
import { serialized } from "@/lib/api-response";
import { clearLeaderboardCache } from "@/lib/leaderboards/compute-public-leaderboards";
import { prisma } from "@tiki-acca/database";
import {
  avatarPath,
  minChars,
  updateUserSettingsSchema,
  type UpdateUserResponse,
} from "@tiki-acca/shared";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";

export async function GET() {
  const { session, error } = await requireSession();
  if (error) return error;

  const user = await prisma.user.findUnique({
    where: { id: session!.user!.id },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      name: true,
      email: true,
      avatarKey: true,
      showOnLeaderboards: true,
      totalPoints: true,
      legsWon: true,
      legsLost: true,
      memberships: {
        include: {
          group: { select: { id: true, name: true } },
        },
      },
    },
  });

  if (!user) return NextResponse.json({ user: null });
  const { avatarKey, ...rest } = user;
  return NextResponse.json({ user: { ...rest, avatarUrl: avatarPath(avatarKey) } });
}

/** Account settings: currently "Show me on public leaderboards". */
export async function PATCH(request: Request) {
  const { session, error } = await requireSession();
  if (error) return error;

  const parsed = updateUserSettingsSchema.safeParse(
    await request.json().catch(() => null)
  );
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings" }, { status: 400 });
  }

  const user = await prisma.user.update({
    where: { id: session!.user!.id },
    data: { showOnLeaderboards: parsed.data.showOnLeaderboards },
    select: { showOnLeaderboards: true },
  });
  // Opting out should take effect on the next leaderboard load.
  clearLeaderboardCache();

  return NextResponse.json(serialized(user) satisfies UpdateUserResponse);
}

const deleteAccountSchema = z.object({ password: z.string().check(minChars(1)) });

/**
 * Delete the account (App Review 5.1.1(v)). Personal data is anonymised and all
 * device access revoked; the user row itself is kept as a tombstone so other
 * members' group history, legs, and chat stay intact ("Former member").
 * Sole-owned groups pass to the longest-standing other member, or are deleted
 * when the leaver is the only member.
 */
export async function DELETE(request: Request) {
  const { session, error } = await requireSession({ allowUnverified: true });
  if (error) return error;
  const userId = session!.user!.id;

  const parsed = deleteAccountSchema.safeParse(
    await request.json().catch(() => null)
  );
  if (!parsed.success) {
    return NextResponse.json({ error: "Password is required" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, passwordHash: true },
  });
  if (!user) {
    return NextResponse.json({ error: "Account not found" }, { status: 404 });
  }
  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!valid) {
    return NextResponse.json({ error: "Incorrect password" }, { status: 403 });
  }

  await prisma.$transaction((tx) => anonymiseAccount(tx, userId));

  return NextResponse.json({ ok: true });
}
