import { requireSession } from "@/lib/api-auth";
import {
  postLegChangedMessage,
  postLegRemovedMessage,
  tryPostSystemMessage,
} from "@/lib/chat/system-messages";
import { isBookmakerHubUrl } from "@/lib/odds/betslip-links";
import { sortQuotesByBestOdds } from "@tiki-acca/shared";
import { lockRoundWithAccaPricing } from "@/lib/odds/lock-round";
import { findSelection } from "@/lib/odds/provider";
import { bookmakerLinksFromQuotes } from "@/lib/odds/quotes";
import { isCompetitionEnabled } from "@/lib/competitions/settings";
import { claimAndLockRound } from "@/lib/rounds/claim-lock-round";
import { firstKickoff } from "@/lib/rounds/first-kickoff";
import { CALLED_OFF_FIXTURE_ERROR, isFixtureCalledOff } from "@/lib/results/called-off-fixtures";
import { prisma } from "@tiki-acca/database";
import {
  editLegSchema,
  effectiveLegQuota,
  openRoundReadyToLock,
  findConflictingFixtureLeg,
  findOutrightMixConflict,
  formatFixtureConflictError,
  formatOutrightMixError,
  getCompetitionById,
} from "@tiki-acca/shared";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const { session, error } = await requireSession();
  if (error) return error;

  const { id: legId } = await params;
  const body = await request.json().catch(() => null);
  const parsed = editLegSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const leg = await prisma.leg.findUnique({
    where: { id: legId },
    include: { round: { include: { legs: true } } },
  });

  if (!leg) {
    return NextResponse.json({ error: "Leg not found" }, { status: 404 });
  }

  if (leg.userId !== session!.user!.id) {
    return NextResponse.json({ error: "You can only edit your own leg" }, { status: 403 });
  }

  const membership = await prisma.groupMember.findUnique({
    where: {
      groupId_userId: { groupId: leg.round.groupId, userId: session!.user!.id },
    },
    select: { userId: true },
  });
  if (!membership) {
    return NextResponse.json({ error: "You are no longer a member of this group" }, { status: 403 });
  }

  const round = leg.round;
  if (round.status !== "open" && round.status !== "locked") {
    return NextResponse.json({ error: "Round is already settled" }, { status: 400 });
  }

  // Void picks don't count towards the cutoff. A locked acca with no live
  // picks left settles at 1.00 — there is no match left to swap in before.
  const cutoff = firstKickoff(round.legs);
  if (!cutoff && round.status === "locked") {
    return NextResponse.json(
      { error: "Every match in this acca is off, so it can no longer be changed." },
      { status: 403 }
    );
  }
  if (cutoff && new Date() >= cutoff) {
    return NextResponse.json(
      { error: "Editing is closed. The first match in this acca has kicked off." },
      { status: 403 }
    );
  }

  const competition = getCompetitionById(parsed.data.competitionId);
  if (!competition) {
    return NextResponse.json({ error: "Unknown competition" }, { status: 400 });
  }

  if (!(await isCompetitionEnabled(parsed.data.competitionId))) {
    return NextResponse.json({ error: "Competition is not available" }, { status: 403 });
  }

  const selectionData = await findSelection(
    parsed.data.fixtureId,
    parsed.data.marketType,
    parsed.data.selectionId,
    parsed.data.competitionId
  );

  if (!selectionData) {
    return NextResponse.json({ error: "Invalid selection" }, { status: 400 });
  }

  const { fixture, market, selection } = selectionData;

  if (new Date(fixture.kickoff) <= new Date()) {
    return NextResponse.json({ error: "That fixture has already kicked off" }, { status: 400 });
  }

  // A void pick's match is off: another market on it, or any other called-off
  // match, would only go void again once the acca is priced with it.
  if (
    (leg.outcome === "void" && fixture.id === leg.fixtureId) ||
    (await isFixtureCalledOff(competition.id, fixture))
  ) {
    return NextResponse.json({ error: CALLED_OFF_FIXTURE_ERROR }, { status: 409 });
  }

  const fixtureConflict = findConflictingFixtureLeg(
    round.legs,
    fixture.id,
    leg.id
  );
  if (fixtureConflict) {
    return NextResponse.json(
      { error: formatFixtureConflictError(fixtureConflict) },
      { status: 409 }
    );
  }

  const outrightMix = findOutrightMixConflict(round.legs, fixture.id, leg.id);
  if (outrightMix) {
    return NextResponse.json({ error: formatOutrightMixError(outrightMix) }, { status: 409 });
  }

  const quote = sortQuotesByBestOdds(selection.odds)[0];
  if (!quote) {
    return NextResponse.json({ error: "No odds available for this selection" }, { status: 400 });
  }

  const bookmakerLinks = bookmakerLinksFromQuotes(selection.odds);
  const betslipUrl =
    quote.link && !isBookmakerHubUrl(quote.link) ? quote.link : bookmakerLinks[quote.bookmakerId] ?? null;

  // Snapshot the previous pick so a failed reprice can restore it.
  const previous = {
    fixtureId: leg.fixtureId,
    homeTeam: leg.homeTeam,
    awayTeam: leg.awayTeam,
    competitionId: leg.competitionId,
    competition: leg.competition,
    matchId: leg.matchId,
    kickoff: leg.kickoff,
    marketType: leg.marketType,
    marketLabel: leg.marketLabel,
    selectionId: leg.selectionId,
    selectionLabel: leg.selectionLabel,
    odds: leg.odds,
    bookmakerId: leg.bookmakerId,
    bookmakerName: leg.bookmakerName,
    betslipUrl: leg.betslipUrl,
    bookmakerLinks: leg.bookmakerLinks ?? undefined,
    outcome: leg.outcome,
  };

  const updatedLeg = await prisma.leg.update({
    where: { id: leg.id },
    data: {
      fixtureId: fixture.id,
      homeTeam: fixture.homeTeam,
      awayTeam: fixture.awayTeam,
      competitionId: competition.id,
      competition: competition.name,
      matchId: null,
      kickoff: new Date(fixture.kickoff),
      marketType: market.type,
      marketLabel: market.label,
      selectionId: selection.id,
      selectionLabel: selection.label,
      odds: quote.odds,
      bookmakerId: quote.bookmakerId,
      bookmakerName: quote.bookmakerName,
      betslipUrl,
      bookmakerLinks: Object.keys(bookmakerLinks).length > 0 ? bookmakerLinks : undefined,
      outcome: "pending",
    },
    include: { user: { select: { name: true } } },
  });

  // A locked acca changes shape when a leg changes — reprice the whole thing.
  // Re-read the status: the round may have locked (final member submitted)
  // between our earlier check and the leg update.
  const currentRound = await prisma.round.findUnique({
    where: { id: round.id },
    select: { status: true },
  });
  const repriced = currentRound?.status === "locked";

  if (repriced) {
    try {
      // Void legs (postponed…) count at 1.00 — price without them.
      const legs = await prisma.leg.findMany({
        where: { roundId: round.id, outcome: { not: "void" } },
      });
      await lockRoundWithAccaPricing(round.id, legs);
    } catch (err) {
      // Restore the previous pick so the acca stays priceable.
      await prisma.leg.update({ where: { id: leg.id }, data: previous });
      console.error("[legs] reprice after edit failed", err);
      return NextResponse.json(
        { error: "Could not reprice the acca with that pick. Please try a different selection." },
        { status: 502 }
      );
    }
  }

  // Announce only after a possible reprice has succeeded — a rolled-back
  // edit must not be announced. The new message supersedes the old
  // announcement for betslip reaction mirroring (found via legId, latest wins).
  await tryPostSystemMessage("leg_changed", () =>
    postLegChangedMessage(prisma, updatedLeg, updatedLeg.user.name)
  );

  // Swapping out a void pick can complete an open round: a reopened round
  // locks again as soon as no void legs remain.
  let locked = false;
  if (!repriced) {
    const openRound = await prisma.round.findUnique({
      where: { id: round.id },
      include: { legs: true, group: { include: { members: true } } },
    });
    if (
      openRound?.status === "open" &&
      openRoundReadyToLock({
        reopened: Boolean(openRound.reopenedAt),
        memberUserIds: openRound.group.members.map((m) => m.userId),
        legs: openRound.legs,
        legsPerMember: effectiveLegQuota(openRound),
      })
    ) {
      try {
        locked = (await claimAndLockRound(round.id)).ok;
      } catch (err) {
        // The round stays open; kickoff lock or the next change retries.
        console.error("[legs] lock after swap failed", round.id, err);
      }
    }
  }

  return NextResponse.json({ leg: updatedLeg, repriced, locked });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { session, error } = await requireSession();
  if (error) return error;

  const { id: legId } = await params;
  const leg = await prisma.leg.findUnique({
    where: { id: legId },
    include: {
      user: { select: { name: true } },
      round: { include: { legs: true } },
    },
  });

  if (!leg) {
    return NextResponse.json({ error: "Leg not found" }, { status: 404 });
  }

  if (leg.userId !== session!.user!.id) {
    return NextResponse.json({ error: "You can only remove your own leg" }, { status: 403 });
  }

  const membership = await prisma.groupMember.findUnique({
    where: {
      groupId_userId: { groupId: leg.round.groupId, userId: session!.user!.id },
    },
    select: { userId: true },
  });
  if (!membership) {
    return NextResponse.json({ error: "You are no longer a member of this group" }, { status: 403 });
  }

  if (leg.round.status !== "open") {
    return NextResponse.json(
      { error: "This pick can no longer be removed because the acca is locked" },
      { status: 403 }
    );
  }

  if (leg.round.reopenedAt) {
    return NextResponse.json(
      { error: "This acca reopened only so a void pick can be swapped. Change it instead." },
      { status: 403 }
    );
  }

  const cutoff = firstKickoff(leg.round.legs);
  if (cutoff && new Date() >= cutoff) {
    return NextResponse.json(
      { error: "Removing picks is closed. The first match in this acca has kicked off." },
      { status: 403 }
    );
  }

  await prisma.leg.delete({ where: { id: leg.id } });

  await tryPostSystemMessage("leg_removed", () =>
    postLegRemovedMessage(prisma, leg, leg.user.name)
  );

  return NextResponse.json({ removed: true, legId: leg.id });
}
