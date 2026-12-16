import { signedInPage } from "./support/actors";
import { createGroupWithMembers, createUser, db } from "./support/db";
import { expect, test } from "./support/test";

/** Five settled bets: the owner's picks win at 2.50, the member's lose at 2.00. */
async function settleBets(groupId: string, ownerId: string, memberId: string) {
  for (let i = 0; i < 5; i++) {
    const kickoff = new Date(Date.now() - (i + 2) * 3_600_000);
    const leg = (userId: string, outcome: "won" | "lost", odds: number) => ({
      userId,
      fixtureId: `e2e-board-${groupId}-${i}`,
      homeTeam: "Arsenal",
      awayTeam: "Chelsea",
      competition: "Premier League",
      kickoff,
      marketType: "match_winner",
      marketLabel: "Match result",
      selectionId: outcome === "won" ? "home" : "away",
      selectionLabel: outcome === "won" ? "Arsenal" : "Chelsea",
      odds,
      bookmakerId: "bet365",
      bookmakerName: "Bet365",
      outcome,
      pointsAwarded: outcome === "won" ? odds - 1 : -1,
    });
    await db.round.create({
      data: {
        groupId,
        status: "settled",
        betNumber: i + 2,
        combinedOdds: 5,
        lockedAt: kickoff,
        settledAt: new Date(Date.now() - i * 60_000),
        legs: { create: [leg(ownerId, "won", 2.5), leg(memberId, "lost", 2)] },
      },
    });
  }
}

test("players and groups appear on the global leaderboards, and players can hide their name", async ({
  browser,
}) => {
  const owner = await createUser("Topper");
  const member = await createUser("Shy");
  const group = await createGroupWithMembers(owner, [member]);
  await settleBets(group.id, owner.id, member.id);

  // The member hides themselves from Account.
  const memberPage = await signedInPage(browser, member, "/account");
  const toggle = memberPage.getByTestId("leaderboard-visibility");
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  const saved = memberPage.waitForResponse(
    (res) => res.url().endsWith("/api/user") && res.request().method() === "PATCH"
  );
  await toggle.uncheck();
  expect((await saved).ok()).toBe(true);
  await expect(toggle).not.toBeChecked();

  const page = await signedInPage(browser, owner, "/leaderboards");
  await expect(page.getByRole("heading", { level: 1, name: "Leaderboards" })).toBeVisible();
  // All time is the default; the season board says when it runs.
  await expect(page.getByTestId("leaderboard-period")).toHaveText("All time");
  await expect(page.getByTestId("leaderboard-season-dates")).toHaveCount(0);
  await expect(page.getByTestId("leaderboard-standing")).toContainText(/You're #\d+ of \d+ players/);

  const players = page.getByTestId("leaderboard-player-row");
  const me = players.filter({ hasText: owner.name });
  await expect(me).toContainText("You");
  await expect(me).toContainText("5W · 0L");
  await expect(me).toContainText("7.5");
  // The member still ranks, but not by name.
  await expect(players.filter({ hasText: member.name })).toHaveCount(0);
  await expect(players.filter({ hasText: /Player #\d+/ }).filter({ hasText: "0W · 5L" }).first()).toBeVisible();

  await page.getByRole("radio", { name: "Groups" }).click();
  const mine = page.getByTestId("leaderboard-group-row").filter({ hasText: group.name });
  await expect(mine).toContainText("Your group");
  await expect(mine).toContainText("0/5 accas landed");

  await page.getByRole("radio", { name: "This season" }).click();
  await expect(page.getByTestId("leaderboard-period")).toHaveText(/Season/);
  await expect(page.getByTestId("leaderboard-season-dates")).toHaveText(/^Runs \d+ \w+ \d{4} – \d+ \w+ \d{4}$/);
  await page.getByRole("radio", { name: "Players" }).click();
  await expect(players.filter({ hasText: owner.name })).toContainText("7.5");

  // Performance gets the pick insights panel.
  await page.goto("/performance");
  const insights = page.getByTestId("pick-insights");
  await expect(insights).toContainText("Picks by odds");
  await expect(insights).toContainText("5 wins in a row");

  // Competition and bet type tables: bets, average odds, win rate, avg points.
  const competition = page.getByTestId("pick-competitions").getByRole("row", { name: /Premier League/ });
  await expect(competition).toContainText("5");
  await expect(competition).toContainText("2.50");
  await expect(competition).toContainText("100%");
  await expect(competition).toContainText("+1.50");
  await expect(
    page.getByTestId("pick-bet-types").getByRole("row", { name: /Match result/ })
  ).toContainText("+1.50");
});
