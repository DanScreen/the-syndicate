# Tiki Acca — Architecture

**As-built detail:** [CURRENT_STATE.md](./CURRENT_STATE.md) · **Index:** [README.md](./README.md)

---

## Overview

Monorepo, API-first. Web is production; mobile consumes same REST API (**paused**).

```mermaid
flowchart TB
  Web[apps/web] --> Shared[packages/shared]
  Web --> DB[packages/database]
  Web --> Odds[lib/odds]
  Web --> Results[lib/results]
  Web --> Stats[lib/stats]
  Cron[Cloud Scheduler] -->|sync-matches, warm-odds-cache| Web
  Mobile[apps/mobile] -.-> Web
  Web --> Client[packages/client]
  Mobile --> Client
  Client --> Shared
  Mobile --> Shared
```

---

## Stack

| Layer | Choice |
|-------|--------|
| Web | Next.js 15 App Router, TypeScript, Tailwind v4, Recharts |
| API | Next.js Route Handlers `/api/*` |
| DB | PostgreSQL, Prisma |
| Auth | Auth.js v5 credentials, JWT sessions |
| Validation | Zod in `packages/shared` |
| Deploy | Cloud Run, Cloud SQL, GitHub Actions |
| IaC | Terraform `infra/terraform/` |

---

## Data model

| Entity | Purpose |
|--------|---------|
| **User** | Account; `firstName` / `lastName` / `name` (full display); `role` (`user` \| `admin`); `emailVerifiedAt` (null = unconfirmed, gated); aggregate `totalPoints`; `avatarKey` (null = initials) |
| **UserAvatar** | Profile picture bytes (256px WebP), one row per user, kept off `User` so ordinary queries never load it. Stored in Postgres rather than a bucket: small, no new infrastructure, covered by backups and account deletion |
| **EmailVerificationToken** | One-time confirm-email link; SHA-256 token hash, the address it was sent to, 24h expiry, used-at |
| **MobileSession** | Revocable native-device login; SHA-256 token hash, user, created/last-used/revoked timestamps |
| **Group** | Name, invite code, owner, status, `legsPerMember` (1–3), `maxActiveBets` (1–5; default 1) |
| **GroupMember** | Membership, group role, group-scoped points, chat `lastReadMessageAt` |
| **Round** | One acca: group-scoped `betNumber`; open → locked → settled; `legsPerMember` snapshot; `accaBookmakerRankings` JSON at lock |
| **Leg** | Pick slot (`legIndex` 1..quota) per member: fixture, `competitionId`, market, odds, outcome |
| **Match** | Canonical fixture result, written by consensus over provider observations; `finishedAt` + `scoreStableSince` (provisional leg outcomes at FT; round settles after 15 min stability, 4h max); 24h feed→leg reconcile; `scoreLocked` for admin overrides; `stats` (corners) for stats markets; reused for auto-settle |
| **MatchObservation** | One provider's latest reading of a Match (football-data.org, API-Football); `resolveMatchConsensus` combines them — [specs/odds-and-results-sourcing.md](./specs/odds-and-results-sourcing.md) |
| **TeamAlias** | Learned team-name equivalences for mapping provider fixtures onto Matches |
| **AnalyticsEvent** | Product analytics: `sign_up`, `login`, `page_view` |
| **RoundMessage** | Group-scoped user/system chat message; optional `roundId` for bet context and `legId` for pick announcements |
| **MessageReaction** | Constrained emoji reaction, unique per message/user/emoji |

Schema: `packages/database/prisma/schema.prisma`

---

## Subsystems

### Odds
Live ([The Odds API](https://the-odds-api.com/)) or mock. Fixtures fetched **per competition** slug. Bulk + lazy per-event markets. Retail bookmaker filter. At lock: `rankAccaBookmakers()` stores ranked list on `Round`.

→ [CURRENT_STATE.md](./CURRENT_STATE.md#odds--competitions-today)

### Settlement
**System-only** — hands-off after match sync (every 5 min UTC); owner settle routes removed (July 2026) so bets are never self-graded. Escape hatch: platform admins settle stuck rounds from the **settlement queue** (`/admin/settlement`), which flags legs still pending 2h+ after kickoff (including remaining legs after an early loss). Sync bypasses football-data cache; leg outcomes update as matches finish; round settles when **any leg loses** or **all legs are won/void**. Unfinished legs on a busted acca resolve later via `applyDeferredLegOutcome()`. Market resolution in `resolve-leg.ts`. Email notifications on lock/settle (Resend, optional). Settlement funnels through a transactional `applyRoundSettlement()` with an atomic `locked → settled` claim (`updateMany`), so overlapping settle attempts award points **exactly once** — the loser throws `RoundNotSettleableError` and no-ops. The leg-lock transition (`open → locked`) uses the same claim pattern so only one final-leg submission reprices the acca.

### Concurrent bets
Groups may have 1–5 simultaneous `open`/`locked` rounds. `POST /api/groups/[id]/rounds` is member-accessible only when the owner cap exceeds 1, the cap has room, and no open round is empty. Creation and cap changes take a PostgreSQL transaction-level advisory lock keyed by group ID, preventing concurrent requests from exceeding the cap. API responses expose `activeRounds` with round-scoped betslip data while retaining the legacy singular fields during mobile rollout.

→ [specs/concurrent-group-bets.md](./specs/concurrent-group-bets.md)

### Leg editing
Members edit their own leg via `PATCH /api/legs/[id]` while the round is `open` or `locked`, until the **earliest kickoff** among the round's legs. Picks are re-validated like a fresh submit; edits on locked rounds re-run `lockRoundWithAccaPricing()` (combined odds, rankings, and deeplinks refresh at current prices) with rollback if repricing fails. After the first match kicks off, picks are final.

→ [CURRENT_STATE.md](./CURRENT_STATE.md#settlement)

### Scoring
**Void legs:** a leg on a postponed/cancelled match is voided by `voidPostponedLegs()` on the sync cron and counts at 1.00; the acca price excludes it via `effectiveAccaOdds()` at read time (`combinedOdds` is never rewritten). A locked round whose other legs have not kicked off reopens (`Round.reopenedAt`) for a swap-only window and relocks when no void legs remain or at the next kickoff. Details in [CURRENT_STATE](./CURRENT_STATE.md#void-picks-postponed-or-cancelled-matches).

**Unit-stake points:** win `odds−1`, loss `−1`, void `0`. **Points are the primary user-facing metric.** Profit equivalent: `points × stake` via `profitFromPoints()`. `Round.profitLossGbp` retained for admin/settlement.

→ `packages/shared/src/scoring.ts` · [specs/platform-admin.md](./specs/platform-admin.md)

### Stats
Computed on read from settled rounds. Group + member + **cross-group user** APIs; Recharts on group Leaderboard (stats section) and `/performance` page. Share cards for copy/Web Share. Cross-group stats include **pick insights** (odds bands, sides, competitions and bet types by average points, months, streaks, odds value, acca contribution) built per group so the Performance filter can narrow them.

→ `apps/web/src/lib/stats/`

### Public leaderboards
Platform-wide player and group standings, computed on read from the same rounds as Performance and cached in memory for 60 s per period. Season windows are code-defined (`SEASONS` in `packages/shared`), not a table. `User.showOnLeaderboards` anonymises a player as "Player #N" for everyone but themselves.

→ `apps/web/src/lib/leaderboards/` · [spec](./specs/seasons-and-public-leaderboards.md)

### Group chat
Each group has one permanent polling thread in a dedicated web/mobile Chat tab. `RoundMessage.groupId` owns every message; nullable `roundId` preserves **Bet #N** context for lifecycle system events while user messages remain group-wide. Existing round messages were backfilled by `20260718200000_group_scoped_chat`. Lifecycle messages are persisted at event time and gated by the lock/settlement atomic claims. Reactions attach to messages; pick rows mirror the latest announcement selected by `legId`. `GroupMember.lastReadMessageAt` drives Chat-tab and group-card unread badges. Chat push is push-only, sender-suppressed, foreground-suppressed from active polling, limited to one delivery per user/group ten-minute bucket, and deep-links to Chat.

→ `apps/web/src/lib/chat/` · `apps/web/src/components/group/chat.tsx` · `apps/mobile/src/components/group-chat.tsx` · [spec](./specs/group-chat.md)

### Web UI layout
- **Header:** Logo + “Social Group Betting” tagline; `AppNav` — Home → About → Groups → Performance → Leaderboards → Admin (admins) → Blog (rightmost); greeting **Hi, {name}** → `/account`; logo + Home → `/`
- **Marketing chrome:** `SessionAwareMarketingHeader` (`useSession`) so force-static `/blog` still shows signed-in `AppHeader`
- **Group shell:** `groups/[id]/layout.tsx` + `GroupDataProvider` — shared fetch for sub-pages; polls every 60s while any acca is locked
- **Group tabs:** Bet (`/groups/[id]`, with paged settled-bet history), Leaderboard, Chat, Invite, Settings (owner). The mobile app shows Bet / Leaderboard / Chat as tabs and reaches Invite and Settings from its group header
- **Locked round:** per-leg outcome badges (Won/Lost/Awaiting) → locked combined odds + bookmaker → betslip CTA until first result, then tracking only (no bookmaker comparison)

→ [CURRENT_STATE.md](./CURRENT_STATE.md#web-pages)

### Auth
Split config: edge-safe `auth.config.ts` (middleware, no Prisma) + `auth.ts` (credentials, DB). Web sessions include `user.role` and `user.isEmailVerified`; both are refreshed from DB on each JWT update. Mobile sign-in creates a random, non-expiring bearer token; only its SHA-256 hash is stored in `MobileSession`. Explicit mobile sign-out revokes that device session. `requireSession()` accepts either a mobile bearer session or an Auth.js cookie; legacy 30-day mobile JWTs remain accepted during rollout. Unconfirmed emails are rejected by `requireSession()` with 403 `email_unverified` unless the route opts in with `allowUnverified`; web middleware and the mobile root layout route those users to a verify screen. Details: [CURRENT_STATE.md#email-verification](./CURRENT_STATE.md#email-verification).

### Platform admin
`ADMIN_EMAILS` env promotes users to `role: admin`. Admin tab in `AppNav`; pages at `/admin/*`; APIs at `/api/admin/*`. Session role refreshed from DB on each request — no re-login after adding an email. Lightweight `AnalyticsEvent` logging.

→ [specs/platform-admin.md](./specs/platform-admin.md)

### Marketing (public)
Homepage (`/`), about (`/about`), blog (`/blog`) — public; signed-in chrome via `SessionAwareMarketingHeader` (not build-time `auth()`, which would bake signed-out UI into static blog). Turf Green tokens + Triangle rondo logo. Copy in `lib/marketing-content.ts`. **Blog is file-based**: MDX posts in `apps/web/content/blog/` rendered statically at build (`lib/blog.ts`, next-mdx-remote) — no DB, no CMS; publishing = git push. SEO is frontmatter-driven and generated uniformly per post: canonical, OpenGraph/Twitter, `BlogPosting` JSON-LD, a 1200×630 `opengraph-image.tsx` per post, and `/blog/tag/[tag]` hub pages. **Authoring standards are strict — see [BLOG.md](./BLOG.md)** before adding or editing a post. Favicon URLs in `layout.tsx` use `?v=` cache-bust against Cloudflare immutable caching. `sitemap.ts` + `robots.ts` cover marketing + blog + tag routes.

→ [BRAND.md](./BRAND.md)

---

## Deployment

GCP: Cloud Run + Cloud SQL + Secret Manager + **Cloud Scheduler** (all provisioned by Terraform in `infra/terraform/`). Cron jobs call `POST /api/internal/sync-matches` and `POST /api/internal/warm-odds-cache` with Bearer `CRON_SECRET` from Secret Manager.

See [DEPLOYMENT.md](./DEPLOYMENT.md).

Production URL: **https://www.tikiacca.com** (Cloudflare → Cloud Run, `europe-west2`).

---

## Mobile

Expo app in `apps/mobile/` — member-facing parity includes the round lifecycle, stats, history, notifications, and group chat.

**Target:** functional parity with the website for member-facing flows. **Strategy:** [specs/mobile-apps.md](./specs/mobile-apps.md) — API-first, shared `packages/shared` contracts (types, view logic such as `deriveRoundView`, copy), shared `packages/client` React hooks for data (group data, chat, leg picker), EAS release for iOS + Android. Each app keeps only its UI.

**Auth:** `POST /api/auth/mobile/sign-in` → revocable bearer session; `POST /api/auth/mobile/sign-out` revokes it; `requireSession()` accepts Bearer or Auth.js cookie.

**Resume when:** web validated with real users (foundation / shared-contract work can start in parallel). See [ROADMAP.md](./ROADMAP.md).
