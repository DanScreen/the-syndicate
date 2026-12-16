# Tiki Acca — Product

**Pitch:** Social groups where each member adds one leg to a shared football acca, track performance together, compete on picks.

**Brand & marketing:** [BRAND.md](./BRAND.md) · Public pages: `/`, `/about`, `/blog` (reachable when signed in; logo + Home → `/`; tagline always shown)

**As-built detail:** [CURRENT_STATE.md](./CURRENT_STATE.md) · **Planned features:** [specs/](./specs/) · **Next work:** [ROADMAP.md](./ROADMAP.md)

---

## Target users

- Recreational football bettors, friend groups, pub groups
- Future: other sports (update this doc first)

---

## Core flows

### 1. Onboarding
Sign up (first + last name) → **confirm email** (tap the link we send; wrong address can be fixed on the same screen) → **Groups** home (`/dashboard`) listing groups. Nobody can use groups until their email is confirmed — including accounts created before verification existed. Cross-group stats on **Performance** (`/performance`). Header greets with first name only — tap **Hi, {name}** for **Account** (`/account`: profile picture, notifications + sign out). Every member has an avatar: their initials on a colour by default, or a photo they upload from Account on the website or the app (shown to members of their groups; **Remove photo** goes back to initials).

### 2. Create / join group
Owner creates group (name only) → invite code + link, shown on the group's **Invite** tab (any member can share it). Anyone with the link opens `/groups/join?code=`. If signed out, the page prompts **Sign in** or **Sign up** (invite preserved via `callbackUrl`); after auth (and email confirmation for new accounts) they return and join.

### 3. Build the acca
1. Each group starts with an open bet on the **Round** tab — no manual start step. The owner chooses a maximum of **1–5 active bets** (default 1). Above 1, any member can start another bet when below the cap, provided every existing open bet already has at least one leg. Lowering the maximum never cancels existing bets; the new limit takes over as they conclude.
2. Group owner sets **legs per member** (1, 2, or 3 — default 1) when creating the group or in **Settings**; changing it updates all eligible **open** bets immediately (locked / in-progress bets keep their quota)
3. Each member picks a **competition**, fixture, market, selection (4-step form) for each of their legs. Selecting a competition collapses the league list (**Change competition** to browse again); selecting a fixture collapses the fixture list (**Change fixture** to browse again); selecting a market collapses the long market catalogue and immediately reveals that market's outcomes (**Change market** returns to the catalogue).
4. **Best odds only** shown per selection
   - A round allows only **one leg per fixture**. Same-match combinations need bookmaker bet-builder prices adjusted for correlation, which the current odds feed does not provide. When this blocks a fixture, the web/mobile picker explains that the rule keeps combined odds accurate; the public FAQ gives the full rationale.
5. Everyone fills their quota **or the first submitted leg kicks off** → acca **locks** with best combined bookmaker (members under quota miss or enter partial)
6. Members receive **email notification** when acca locks (if Resend configured)
7. When the final active bet settles, a new open bet starts automatically. With a higher cap, members can create replacements before other bets settle.
8. Each group has one permanent web/mobile **Chat** tab shared by every bet. Pick submissions, changes, removals, lock, results, and settlement appear as **Bet #N**-labelled system messages; members can post group-wide text (profanity-filtered) and react using the quiet **React** control. Pick rows mirror reactions from their latest announcement.

On the overall Groups screen, a group with one active bet keeps its detailed betslip preview. A group with multiple active bets shows a compact action-first overview instead: Bet number, Open / Locked / In play status, pick or settlement progress, missing picks for the current member, and available combined odds.

→ [specs/competitions-and-results.md](./specs/competitions-and-results.md)

### 4. Place & track
While the bet is open: leg picker shows **best odds only** per selection; **Compare bookmakers** shows the current ranking from legs submitted so far. Once locked: **frozen combined odds** and the **Compare bookmakers** ranking captured at lock, so members can see which bookmaker gives the best acca odds when they place the bet. Per-leg **Won / Lost / Awaiting** badges update as matches finish. Betslip links shown until the first result; then tracking only. Page auto-refreshes every 60s while locked.

**Solo accas:** a group with **one member** is a valid way to use Tiki Acca alone. Its rounds open with no per-member quota — the member adds up to **10 legs** (a cap, because bookmakers limit accumulators to roughly 12–20 selections and a longer betslip link cannot be placed) and presses **Lock acca** when ready, rather than the acca locking on their first pick. Auto-lock still applies at the 10-leg cap and at first kickoff. Manual lock is deliberately solo-only: in a multi-member group it would lock everyone else out. If someone joins a solo group while an acca is still open, it becomes an ordinary group acca on the spot: the quota reverts to the group's legs-per-member, picks already made stand, and it locks once the new member has picked. Solo rounds count on leaderboards exactly like group rounds. → [specs/solo-unlimited-legs.md](./specs/solo-unlimited-legs.md)

**Editing picks:** members can change their own leg — in open rounds and in locked rounds — until the **first kickoff** among the acca's legs. Editing a locked round reprices the whole acca at current odds. Once the first match starts, picks are final.

**Void picks:** when a pick's match is postponed or cancelled the pick is **void** and counts at 1.00, so the acca carries on at lower odds without it (an acca where every pick is void returns the stake). The pick's owner gets an email and push. If the acca had already locked and none of its other matches have kicked off, the acca **reopens** just for that swap: the owner can pick a replacement until the first kickoff of the other matches, and the acca locks again as soon as they swap (or at that kickoff, without the void pick). Nobody can add or remove picks while it is reopened. Group Chat announces the void pick and the reopen.

**Removing picks:** members can remove only their own leg while the round is still **open** and before the first kickoff. Removal requires confirmation and is announced in Group Chat. Locked and settled accas cannot lose legs.

### 5. Settle & stats
**Settlement is system-only** — the match sync cron (every 5 min) updates leg outcomes as soon as a match finishes (provisionally — feed corrections within 24h auto-reconcile outcomes and points). A round **settles as soon as any leg loses** (group −1) or when every leg is won/void (acca win), but only once the deciding scores have been stable for ~15 minutes (feed corrections for disallowed goals/VAR restart that clock), because a settled round is never reopened. If it was the group’s final active bet, a replacement opens automatically. Unfinished legs on a busted acca keep resolving afterward for personal outcomes/points. Group owners cannot mark outcomes themselves. Platform admins have a web-only **settlement queue** (`/admin/settlement`) and **match results** page (`/admin/results`) to override wrong FT scores or correct leg outcomes. Email on settle. **Leaderboard** tab for member rankings plus group charts and member breakdowns; **History** tab for every settled acca (fixtures, markets, outcomes). User-level **Performance** nav for cross-group stats. Round tab shows a short recent-settled teaser with a link to full history.

**Primary metric:** unit-stake **points** (not £ profit). Users can enter a stake on performance pages to see profit equivalent (points × stake).

→ [specs/group-stats-and-points.md](./specs/group-stats-and-points.md)

### 6. Admin (developers only)
**Public leaderboards:** every signed-in user can open **Leaderboards** (header nav, bottom tab bar, app tab) to see the top players and groups across the platform all time (the default), this season (its start and end dates shown) or this month, and where they stand. Players need a few decided picks to rank. Anyone can hide their name from Account ("Show me on public leaderboards"); they still rank, as "Player #N". → [specs/seasons-and-public-leaderboards.md](./specs/seasons-and-public-leaderboards.md)

**Pick insights:** **Performance** shows what your choices say about you — whether you beat the odds, your hit rate by price band and by home/draw/away, which competitions and bet types earn you the most points per bet (with how many bets and at what average odds), points per month, streaks, your best wins and how often your legs carry (or sink) the group acca. Narrowed by the same group filter as the rest of the page.

Platform admins (`ADMIN_EMAILS`) see an **Admin** tab in the header with `/admin` (product metrics) and platform-wide leaderboards. Role refreshes from DB on each session — no re-login needed after adding an email.

→ [specs/platform-admin.md](./specs/platform-admin.md)

---

## MVP checklist

### Shipped
- [x] Auth, groups, invite flow
- [x] Multi-leg accas — owner sets 1 / 2 / 3 legs per member (web + mobile)
- [x] Solo accas — one-member groups build up to 10 legs and lock manually (web + mobile)
- [x] Concurrent group bets — owner cap 1–5, member creation guard, active-bet switcher (web + mobile; owner testing pending)
- [x] Live odds (The Odds API) + extended markets
- [x] Per-leg competition picker (EPL, Championship, League One/Two, top European leagues, World Cup)
- [x] One leg per fixture per round (avoids inaccurate same-match bet-builder multiplication)
- [x] Leg submit, acca lock, acca bookmaker rankings
- [x] Real bookmaker betslip deeplinks
- [x] Match table + football-data.org sync
- [x] Hands-off auto-settle (system-only; owner settlement removed July 2026; early settle on first loss)
- [x] Editable picks until first kickoff (open + locked rounds; locked edits reprice the acca; web + mobile)
- [x] Remove own picks while a round is open (confirmation + Group Chat event; web + mobile)
- [x] Admin settlement queue with overdue-leg flags (web-only)
- [x] Blog (`/blog`, file-based MDX) + sitemap/robots; session-aware marketing header on static pages
- [x] Public nav: Home / About always reachable when signed in; Blog rightmost in app nav
- [x] Email notifications (round locked / settled)
- [x] Unit-stake points + leaderboard
- [x] Group stats + member stats (charts, favourites)
- [x] Cross-group Performance page + share cards
- [x] Split layout: Groups home, group tabs (Bet / Leaderboard / Chat / Invite; on mobile, Invite is a button in the group header); settled bets sit under the current bet on the Bet tab, 3 at a time with **Show more**
- [x] Marketing homepage + about page (Turf Green brand)
- [x] Platform admin dashboard + leaderboards (admin-only)
- [x] Points-first stats with stake → profit converter
- [x] Locked round UX: in-progress leg results, locked odds only
- [x] Progressive auto-settle (leg outcomes before full acca settles)
- [x] 5-minute match sync cron
- [x] Group chat, lifecycle messages, reactions, unread badges, and batched chat push (web + mobile)

### Backlog
- [ ] Season readiness — World Cup → 2026–27 leagues + FA Cup/EFL Cup — [specs/season-readiness.md](./specs/season-readiness.md)
- [ ] Live matchday (per-leg push + live round view) — [specs/live-matchday.md](./specs/live-matchday.md)
- [ ] Settle-day recap share card — [specs/settle-recap-share.md](./specs/settle-recap-share.md)
- [ ] Affiliate links + improved betslip deeplinks — [specs/affiliate-and-betslips.md](./specs/affiliate-and-betslips.md)
- [x] Public player + group leaderboards with seasons (Phase 1) — [specs/seasons-and-public-leaderboards.md](./specs/seasons-and-public-leaderboards.md)
- [x] Pick insights on Performance (odds bands, sides, competitions and bet types by average points, monthly returns, streaks, odds value, acca contribution)
- [ ] Monthly awards + season filters (Phases 2–3 of the same spec)
- [ ] Streaks & badges — [specs/streaks-and-badges.md](./specs/streaks-and-badges.md) competitions

**Deferred:** paid subscriptions — no current plan; core loop stays free.

Full priority list: [ROADMAP.md](./ROADMAP.md)

---

## Mobile apps

Native **iPhone** and **Android** apps (`apps/mobile/`) match member-facing web. The initial sign-in screen doubles as a compact, non-scrolling brand landing screen using the shared Tiki Acca headline and tagline. **Developer testing** uses Expo Go or a device build (no store fee). **Friend distribution:** Android APK now; iPhone TestFlight after validation.

Full strategy: [specs/mobile-apps.md](./specs/mobile-apps.md) · [DEVELOPER_TESTING.md](../apps/mobile/DEVELOPER_TESTING.md) · [FRIEND_TESTING.md](../apps/mobile/FRIEND_TESTING.md)

---

## Non-goals

- Real money processing or bet placement via API
- Licensed bookmaker operations
- In-play betting

---

## Success metric

**10 users** complete: sign up → group → submit leg → acca locks → settle → view leaderboard.
