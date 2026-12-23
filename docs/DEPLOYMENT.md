# Tiki Acca — Deployment Plan (Google Cloud Platform)

This document records our **intention** to host Tiki Acca on GCP with **continuous deployment from GitHub** on every push to `main`.

## Goals

1. Host the Next.js web app + API on **Cloud Run**
2. Store data in **Cloud SQL for PostgreSQL**
3. Store secrets in **Secret Manager**
4. Build and publish container images to **Artifact Registry**
5. Deploy automatically via **GitHub Actions** when `main` is updated
6. Keep the Expo mobile app separate (EAS builds); point it at the production API URL

## Target architecture

```mermaid
flowchart LR
  Dev[Developer] -->|push main| GitHub[GitHub]
  GitHub --> GHA[GitHub_Actions]
  GHA --> AR[Artifact_Registry]
  GHA --> Migrate[Prisma_migrate_deploy]
  GHA --> CR[Cloud_Run]
  CR --> SQL[Cloud_SQL_Postgres]
  CR --> SM[Secret_Manager]
  Mobile[Expo_iPhone] --> CR
```

## Planned code changes (this repo)

| Area | Change | Status |
|------|--------|--------|
| Database | Switch Prisma from SQLite → PostgreSQL | Done |
| Migrations | Replace `db:push` in prod with `prisma migrate deploy` | Done |
| Local dev | Add `docker-compose.yml` for Postgres | Done |
| Next.js | Enable `output: "standalone"` for containers | Done |
| Container | Add `Dockerfile` + `.dockerignore` | Done |
| CI/CD | Add `.github/workflows/deploy.yml` | Done |
| IaC | Add `infra/terraform/` for GCP resources | Done |
| IaC CI | Add `.github/workflows/terraform.yml` | Done |
| PR checks | Add `.github/workflows/ci.yml` (lint, typecheck, tests) | Done |
| E2E checks | `e2e` job in `ci.yml`: Playwright against a production build + Postgres service; report and traces uploaded on failure ([CURRENT_STATE → Tests](./CURRENT_STATE.md#tests)) | Done |
| Health | Add `GET /api/health` for Cloud Run probes | Done |
| Security | Require `AUTH_SECRET` in production; tighten CORS | Done |
| Docs | Update README + ARCHITECTURE | Done |

## Infrastructure as Code (Terraform)

**All GCP infrastructure is defined in [`infra/terraform/`](../infra/terraform/).** Do not provision Cloud SQL, Scheduler jobs, service accounts, or other durable resources with ad-hoc `gcloud` commands — add or change Terraform instead, then apply via CI or locally.

GCP resources are reproducible across environments.

| Resource | Managed by |
|----------|------------|
| Cloud SQL, Artifact Registry, Secret Manager, IAM, WIF, **Cloud Scheduler** | **Terraform** |
| Docker image build + Cloud Run revision updates | **GitHub Actions** (`deploy.yml`) |
| Terraform plan/apply on `infra/` changes | **GitHub Actions** (`terraform.yml`) |

See [infra/terraform/README.md](../infra/terraform/README.md) for bootstrap, first apply, and GitHub configuration.

### First-time setup order

1. Create GCP project + billing
2. Create GCS state bucket (bootstrap — see Terraform README)
3. Run `terraform apply` locally (creates all infra + WIF)
4. Copy Terraform outputs into GitHub secrets/variables
5. Push app to `main` — `deploy.yml` builds and deploys the Docker image

> **Legacy resource names (intentional):** GCP resources predate the July 2026 rename to Tiki Acca and keep their original identifiers — Cloud SQL DB `the_syndicate` (user `syndicate`), Cloud Run service `the-syndicate-web`, artifact repo `the-syndicate`, Terraform `name_prefix`, state bucket. Renaming them would recreate infrastructure (and migrate data) for zero user value. Do not "fix" these.

## GCP resources (provisioned by Terraform)

These are created automatically by `infra/terraform/`:

1. **GCP APIs** — Cloud Run, Cloud SQL, Artifact Registry, Secret Manager, Cloud Scheduler, IAM, WIF
2. **Cloud SQL** — PostgreSQL 16 instance, database `the_syndicate`, app user
3. **Artifact Registry** — Docker repository (`the-syndicate`)
4. **Secret Manager** — `DATABASE_URL`, `AUTH_SECRET`, and `CRON_SECRET` (auto-generated unless supplied)
5. **Cloud Run** — `the-syndicate-web` service (placeholder image until app deploy)
6. **Cloud Scheduler** — `sync-matches` (every 5 min UTC) and `warm-odds-cache` (every 6 h UTC, optional)
7. **Service accounts** — Cloud Run runtime SA + GitHub deploy SA
8. **Workload Identity Federation** — passwordless GitHub Actions auth

### Manual steps no longer required

Terraform replaces the previous manual GCP setup checklist. Only the **GCS state bucket** bootstrap and **first local `terraform apply`** are done by hand.

### Cloud SQL connection from Cloud Run

Cloud Run attaches to Cloud SQL via Unix socket:

```
postgresql://USER:PASSWORD@localhost/the_syndicate?host=/cloudsql/PROJECT:REGION:INSTANCE
```

Deploy with:

```bash
gcloud run deploy the-syndicate-web \
  --image REGION-docker.pkg.dev/PROJECT/the-syndicate/web:TAG \
  --add-cloudsql-instances PROJECT:REGION:INSTANCE \
  --set-secrets DATABASE_URL=DATABASE_URL:latest,AUTH_SECRET=AUTH_SECRET:latest \
  --set-env-vars NEXTAUTH_URL=https://your-domain.com,AUTH_TRUST_HOST=true,NODE_ENV=production
```

## Match results sync (Cloud Scheduler)

Auto-settle reads from the `Match` table. Populate it on a schedule.

**Managed by Terraform** ([`infra/terraform/scheduler.tf`](../infra/terraform/scheduler.tf)):

| Job | Schedule (UTC) | Endpoint |
|-----|----------------|----------|
| `sync-matches` | `*/5 * * * *` | `POST /api/internal/sync-matches` |
| `warm-odds-cache` | `0 */6 * * *` | `POST /api/internal/warm-odds-cache` |
| `round-reminders` | `*/15 * * * *` | `POST /api/internal/round-reminders` |

Both jobs send `Authorization: Bearer` with the `CRON_SECRET` value. **`CRON_SECRET` is owned by the app deploy workflow** (`deploy.yml` "Ensure CRON_SECRET" step creates/rotates it in Secret Manager so it exists before Cloud Run mounts it, independent of the Terraform workflow). Terraform *reads* it via a data source rather than managing it — this avoids the dual-ownership that previously caused `409 already exists` on `terraform apply`. The scheduler jobs get the bearer value from the `cron_secret` tfvar, not from the secret resource. `DATABASE_URL`/`AUTH_SECRET`, by contrast, are Terraform-owned. Override schedules or `app_base_url` via Terraform variables; see [infra/terraform/README.md](../infra/terraform/README.md).

Needs `FOOTBALL_DATA_API_KEY` and/or `API_FOOTBALL_KEY` on Cloud Run (both via `deploy.yml` from GitHub secrets); it returns 503 only when neither is set. Response includes `ensureMatches`, `sync` (football-data), `apiFootball` (mapped / polled / requests / `quotaRemaining` / errors) and `autoSettle`.

### API-Football (results + stats)

- **Secret:** add `API_FOOTBALL_KEY` to GitHub secrets (Settings → Secrets → Actions); the next `deploy.yml` run passes it to Cloud Run. Without it, the API-Football-only competitions (League One/Two, CL qualifiers, Europa League, Carabao Cup, Nations League, FA Cup) show as **Manual settlement** in `/admin/competitions`, and corners legs aren't auto-settled.
- **Plan:** Pro ($19/mo, 7,500 requests/day). The free plan can't see the current season.
- **Budget per 5-min run:** one `fixtures?date=` request per new UTC date with unmapped locked legs (cached per run; unmapped Matches retry hourly), plus one `fixtures?ids=` request per 20 live / recently-finished Matches. A busy Saturday stays under ~1,000/day. The cron log line `[sync-matches] api-football …` includes the remaining daily quota.
- **Migration:** `20260923120000_match_observations` (runs in `deploy.yml` via `db:migrate:deploy`).

If you previously created `sync-matches` manually, **import** it into Terraform state before apply (see Terraform README).

## Odds cache warm (Cloud Scheduler)

Fixture and extended odds are stored in PostgreSQL (`OddsBulkSnapshot`, `OddsEventSnapshot`) so all Cloud Run instances share the same data. The Odds API is called by cron — not on every user pick when `ODDS_DB_ONLY=true`.

After enabling competitions in `/admin/competitions`, use **Warm odds cache now** on `/admin/odds` (`POST /api/admin/warm-odds-cache`) so fixtures appear immediately instead of waiting up to 6 hours for the next Scheduler run. Same `warmOddsCache()` path as cron; burns credits.

The **`warm-odds-cache`** job is created by Terraform alongside `sync-matches` (see table above). Optional Cloud Run env vars (set in `deploy.yml`): `ODDS_API_CACHE_TTL_MS` (snapshot TTL, code default 30 min; **production sets 7 h**), `ODDS_WARM_CORE_WITHIN_HOURS` (default 72), `ODDS_DB_ONLY=true` (block live API on user requests), `OUTRIGHTS_ENABLED=false` (see [ODDS_PROVIDERS.md](./ODDS_PROVIDERS.md)).

> **The snapshot TTL must exceed the warm-cron interval.** With `ODDS_DB_ONLY=true`, an expired snapshot is not refetched on demand — `readBulkFixtures` returns `null` and users see an **empty fixture list**. The cron runs every 6 h (`warm_odds_cache_schedule`), so the TTL is set to 7 h to cover the gap plus margin. If you shorten the TTL or lengthen the cron schedule, keep TTL > interval or the picker will go blank between runs.

See **[The Odds API — calls, credits & cron](#the-odds-api--calls-credits--cron)** below for the full call inventory and monthly budgeting.

Until the first cron run (or with `ODDS_DB_ONLY` unset), user traffic can still call the API directly as a fallback.

## The Odds API — calls, credits & cron

[The Odds API](https://the-odds-api.com/) bills in **credits**: each request costs `markets × regions` (one region = `uk` by default via `ODDS_API_REGIONS`).

**Match sync (`sync-matches`) does not use The Odds API** — it calls football-data.org and API-Football only.

### Scheduled calls (production)

| Job | Schedule (UTC) | Route | Odds API? |
|-----|----------------|-------|-----------|
| `warm-odds-cache` | `0 */6 * * *` (every 6 h) | `POST /api/internal/warm-odds-cache` | **Yes** |
| `sync-matches` | `*/5 * * * *` (every 5 min) | `POST /api/internal/sync-matches` | No |

Terraform variable `warm_odds_cache_schedule` overrides the warm job schedule.

Each **`warm-odds-cache`** run (`apps/web/src/lib/odds/warm-cache.ts`), per **admin-enabled** competition:

1. **Bulk fixtures** — one `GET /sports/{sport}/odds` with markets `h2h,spreads,totals` → **3 credits** (3 markets × 1 region).
2. **Core extended markets** — one `GET /sports/{sport}/events/{id}/odds` per upcoming fixture kicking off within `ODDS_WARM_CORE_WITHIN_HOURS` (default **72 h**), markets `btts`, `double_chance`, `correct_score`, `alternate_spreads`, `alternate_totals` → **5 credits per fixture**.

**Specials** (corners & cards, 7 credits per fixture) are **not** warmed by cron — fetched when a user clicks “Load more markets”. That on-demand live fetch is **allowed even when `ODDS_DB_ONLY=true`** (otherwise the button would always no-op); the result is written to `OddsEventSnapshot` for later reads.

**Credits per warm run:**

```
3 × (enabled competitions)  +  5 × N
```

where `N` = upcoming fixtures in the warm window for that competition.

**Example (World Cup only, default schedule):** 4 runs/day. If `N = 8` fixtures in the 72 h window:

| Per run | Per day (×4) | Per month (×30) |
|---------|--------------|-----------------|
| 3 + 40 = **43** | **172** | **~5,160** |

With `N = 0` (no fixtures soon): **12 credits/day**, **~360/month**.

Tune `warm_odds_cache_schedule`, `ODDS_WARM_CORE_WITHIN_HOURS`, and enabled competitions in `/admin/competitions` to stay within your plan (free tier: 500 credits/month).

### User-facing calls (avoid in production)

When `ODDS_DB_ONLY=true` (recommended), bulk fixtures, core tiers, picks, and lock read PostgreSQL only — **zero** Odds API calls for those paths. **Specials** remain an intentional on-demand exception (see above).

When `ODDS_DB_ONLY` is unset/false, the app may call the API on cache miss for bulk/core as well:

| Trigger | Endpoint / code path | Credits |
|---------|----------------------|---------|
| Fixture list, no bulk snapshot | `refreshBulkFixturesFromApi` | **3** per competition |
| “Popular extras” tier, no snapshot | `refreshEventMarketsFromApi` tier `core` | **5** per fixture |
| “Corners & cards” tier | `refreshEventMarketsFromApi` tier `specials` | **7** per fixture |

Round **lock** re-reads quotes from the DB via `findSelection` — it does not call the API if snapshots exist.

### Admin / diagnostics

`GET /api/admin/odds-diagnostics` with “Probe API” performs live bulk fetches for debugging — costs the same as a bulk refresh (**3 credits** per probe). Use sparingly when quota is low.

### Recommended production settings

| Setting | Value | Why |
|---------|-------|-----|
| `ODDS_DB_ONLY` | `true` | Bulk/core never burn credits; specials still on demand |
| `ODDS_WARM_CORE_WITHIN_HOURS` | `72` (or lower near tournament) | Limits per-fixture core warms |
| `warm_odds_cache_schedule` | `0 */6 * * *` or less frequent | Balance freshness vs quota |
| Enabled competitions | Minimum needed | Each adds **3 credits** per warm run |

Quota usage is visible on `/admin/odds` (from API response headers, cached in-memory).

## Email notifications (Resend)

Optional. When configured, members receive **email** on round lock, settle, and pick reminders; **push** when the mobile app has registered an Expo token.

1. Create account at [resend.com](https://resend.com) and verify sending domain.
2. Add `RESEND_API_KEY` to GitHub secrets.
3. Add `EMAIL_FROM` GitHub variable (e.g. `Tiki Acca <notifications@tikiacca.com>`).
4. Deploy — `deploy.yml` passes both to Cloud Run.

Optional: `EXPO_ACCESS_TOKEN` for Expo Push API rate limits (mobile push).

User preferences: `/account` (web), mobile Account screen. Legacy `/settings/notifications` redirects. Full spec: [specs/notifications.md](./specs/notifications.md).

Omit either email variable to skip emails (no-op).

Templates: Turf Green branded HTML, all rendered through `renderEmailLayout` in `apps/web/src/lib/notifications/email-layout.ts`. Notifications are in `notifications/templates.ts`, account emails in `lib/auth-email-templates.ts`, and the admin chat-report alert in `lib/admin/email-templates.ts`. New emails get a template in one of these, never inline HTML. Logo asset: `apps/web/public/brand/email-logo.png` (served at `/brand/email-logo.png`). Local preview: `apps/web/scripts/preview-notification-emails.html` (git-ignored; regenerate with `npm run email:preview --workspace=@tiki-acca/web`; it covers every template).

### Deliverability (avoid junk / spam)

Transactional mail still needs correct DNS and a warm reputation. Checklist:

| Step | Action |
|------|--------|
| 1. Custom domain | Send only from `*@tikiacca.com` via Resend — **not** `*.resend.dev` / onboarding addresses. `EMAIL_FROM` must match a verified domain. |
| 2. SPF + DKIM | In Resend → Domains → `tikiacca.com`, add the DNS records Resend shows. In Cloudflare DNS, create them as **DNS only** (grey cloud), not proxied. Wait until Resend shows the domain as **Verified**. |
| 3. DMARC | Add a TXT record at `_dmarc.tikiacca.com`, start gentle: `v=DMARC1; p=none; rua=mailto:you@tikiacca.com`. Tighten to `p=quarantine` once SPF/DKIM are clean for a few weeks. |
| 4. Alignment | From domain (`tikiacca.com`) must align with DKIM/SPF. Prefer `Tiki Acca <notifications@tikiacca.com>` (or `hello@` / `noreply@`) — avoid mismatched display domains. |
| 5. Headers we send | App includes `List-Unsubscribe` → `/account#notifications` and a plain-text part — both help Gmail/Outlook trust. |
| 6. Inbox tests | After DNS: send yourself a lock/settle email, then check [mail-tester.com](https://www.mail-tester.com) (aim ≥8/10) and Gmail “Show original” → SPF/DKIM/DMARC **PASS**. |
| 7. Recipient side | Ask friends to mark “Not spam” / move to Primary once; that trains their mailbox. New domains often land in junk for the first days — volume is low so warming is just: send real transactional mail, don’t blast. |

**Common failure:** Cloudflare orange-cloud on Resend TXT/CNAME records (breaks SPF/DKIM verification). Keep those records DNS-only.

**If still junk after PASS:** Resend dashboard → Domains → check reputation; confirm `EMAIL_FROM` on Cloud Run matches the verified domain; avoid link shorteners and tipster phrases in subjects (templates already avoid these).

## Platform admin

Grant developer access to `/admin` (overview + platform leaderboards).

1. Add `ADMIN_EMAILS` as a GitHub **secret** (comma-separated emails), e.g. `you@example.com,teammate@example.com`.  
   `deploy.yml` reads `secrets.ADMIN_EMAILS` (must match repo config — not `vars`).
2. Deploy — `deploy.yml` passes it to Cloud Run.
3. Each listed user signs in (or refreshes the page) — `User.role` is promoted and reflected in session automatically.
4. New sign-ups with a listed email are created as admin automatically.

**Local:** set `ADMIN_EMAILS` in `apps/web/.env.local` (see `.env.example`).

Full behaviour: [specs/platform-admin.md](./specs/platform-admin.md).

## GitHub repository configuration

### Secrets (Settings → Secrets and variables → Actions)

| Secret | Description |
|--------|-------------|
| `GCP_PROJECT_ID` | GCP project ID |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | WIF provider resource name |
| `GCP_SERVICE_ACCOUNT` | Deploy service account email |
| `CLOUD_SQL_CONNECTION_NAME` | `terraform output cloud_sql_connection_name` |
| `DATABASE_URL` | `terraform output -json github_actions_secrets` (for migration step) |
| `CRON_SECRET` | (Optional) Existing cron bearer — pass to Terraform on first apply to avoid rotation; stored in Secret Manager |
| `RESEND_API_KEY` | Resend API key — **required** for email verification links (and email notifications) |
| `ORIGIN_AUTH_SECRET` | (Optional) Cloudflare origin-auth shared secret — see [DDoS & abuse protection](#ddos--abuse-protection) |
| `TF_STATE_BUCKET` | GCS bucket for Terraform remote state |

### Variables

| Variable | Example |
|----------|---------|
| `GCP_REGION` | `europe-west2` |
| `ARTIFACT_REGISTRY_REPO` | `the-syndicate` |
| `CLOUD_RUN_SERVICE` | `the-syndicate-web` |
| `NEXTAUTH_URL` | `https://www.tikiacca.com` |
| `EMAIL_FROM` | `Tiki Acca <notifications@tikiacca.com>` (optional) |
| `ADMIN_EMAILS` | Comma-separated emails granted platform admin (GitHub **secret** in `deploy.yml`) |

## Deployment flow (on push to `main`)

1. Checkout code
2. Authenticate to GCP (Workload Identity Federation)
3. Build Docker image from repo root `Dockerfile`
4. Push image to Artifact Registry (`:sha` and `:latest` tags)
5. Run `prisma migrate deploy` against Cloud SQL (Auth Proxy in CI)
6. Deploy new revision to Cloud Run with secrets + Cloud SQL attachment
7. Cloud Run serves traffic on HTTPS

## Local development (after Postgres migration)

```bash
docker compose up -d          # start local Postgres
cp apps/web/.env.example apps/web/.env.local
cp packages/database/.env.example packages/database/.env
npm install
npm run db:migrate:deploy     # or db:migrate for new migrations
npm run dev
```

## Mobile apps (iOS and Android)

Mobile is **not** deployed by the web `deploy.yml` pipeline. Native apps are built separately with **Expo** and **[EAS Build](https://docs.expo.dev/build/introduction/)**.

**Strategy and parity plan:** [specs/mobile-apps.md](./specs/mobile-apps.md)

### Friend testing (without store fees)

**Decision (July 2026):** Defer Apple Developer (~£99/yr) and Google Play Console (~£25) until friend groups validate the full acca loop on production.

| Who | Channel | Cost |
|-----|---------|------|
| **Developer (you)** | Expo Go, Simulator, or `expo run:ios --device` on your iPhone | £0 |
| **Android mates** | Preview APK — `eas build --profile preview --platform android` | £0 store fee |
| **iPhone mates** | TestFlight after Apple Developer; web fallback only if needed | Deferred |
| **After validation** | `eas submit` to App Store / Play | Paid accounts |

Guides: [apps/mobile/DEVELOPER_TESTING.md](../apps/mobile/DEVELOPER_TESTING.md) · [apps/mobile/FRIEND_TESTING.md](../apps/mobile/FRIEND_TESTING.md)

### Architecture

- `apps/mobile` → `EXPO_PUBLIC_API_URL` → same Cloud Run API as web (`https://www.tikiacca.com`)
- Auth: `POST /api/auth/mobile/sign-in` → Bearer JWT on all API calls
- No direct database access from the app

### Local development

```bash
cd apps/mobile
cp .env.example .env   # EXPO_PUBLIC_API_URL=http://localhost:3000 for local API
npm run ios            # or npm run android
```

### Production builds (EAS)

`eas.json` is configured in `apps/mobile/`. Full guide: [apps/mobile/README.md](../apps/mobile/README.md).

1. Install EAS CLI: `npm install -g eas-cli` and `eas login`
2. First time only: `cd apps/mobile && eas init` — copy the project UUID into `EAS_PROJECT_ID` in `.env` (or `apps/mobile/app.config.ts` reads it at build time)
3. Build (after friend validation, or Android APK anytime):

   ```bash
   cd apps/mobile
   eas build --profile preview --platform android   # friend APK — no store fee
   eas build --profile preview --platform ios       # needs Apple Developer
   eas build --profile production --platform all    # store binaries
   ```

4. Submit (**after** paid store accounts):

   ```bash
   eas submit --platform ios --profile production --latest
   eas submit --platform android --profile production --latest
   ```

| Setting | Value |
|---------|-------|
| iOS bundle ID | `com.tikiacca.app` |
| Android package | `com.tikiacca.app` |
| URL scheme | `tikiacca` |
| Production API | `EXPO_PUBLIC_API_URL=https://www.tikiacca.com` (in `eas.json` profiles) |

Store listing copy: [apps/mobile/STORE_LISTING.md](../apps/mobile/STORE_LISTING.md).  
Icons/splash: `apps/mobile/assets/` — export checklist in [BRAND.md](./BRAND.md#cross-platform-brand).

### CI

[`.github/workflows/eas.yml`](../.github/workflows/eas.yml) — a push to `main` that bumps `expo.version` in `apps/mobile/app.json` runs a `production` EAS build with `--auto-submit` to the stores; manual **workflow_dispatch** for ad-hoc builds. Details: [apps/mobile/README.md → CI](../apps/mobile/README.md#ci).

**GitHub secret:** `EXPO_TOKEN` (expo.dev → Access tokens). **Repo variable (optional):** `MOBILE_RELEASE_PLATFORMS` — `ios` (default), `android` or `all`. Store submit credentials (App Store Connect API key, Google service account key) live on EAS, not GitHub.

### Universal links (optional)

`app.json` declares `associatedDomains` (iOS) and Android App Links for `https://www.tikiacca.com/groups/*`. For taps from Safari/Chrome to open the native app, host:

- `https://www.tikiacca.com/.well-known/apple-app-site-association`
- `https://www.tikiacca.com/.well-known/assetlinks.json`

Until those are live, use custom scheme links: `tikiacca://groups/join?code=`.

### Deep links

Custom scheme: `tikiacca` (`app.json`).

| URL | Route |
|-----|-------|
| `tikiacca://groups/join?code=INVITE` | Join group (stores code if signed out; pre-fills after sign-in) |
| `tikiacca://groups/{groupId}` | Open group round tab |

Test on simulator:

```bash
xcrun simctl openurl booted "tikiacca://groups/join?code=YOURCODE"
```

Universal links (`https://www.tikiacca.com/groups/join?code=`) open the website until associated domains are configured in Phase 5.

### CORS

Mobile uses Bearer tokens, not browser cookies. If API CORS is tightened, ensure mobile origins are not blocked for any Expo web preview; native apps are not subject to browser CORS.

## Terraform vs deploy.yml: who owns what

Both Terraform and `deploy.yml` write to the same Cloud Run service, so the split
matters:

| Owned by | What |
|----------|------|
| `deploy.yml` (`gcloud run deploy`) | The container **image** and the **entire runtime env** (~15 vars from GitHub secrets: `ODDS_API_KEY`, `FOOTBALL_DATA_API_KEY`, `API_FOOTBALL_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_EMAILS`, `ORIGIN_AUTH_SECRET`, the `ODDS_*` flags) |
| Terraform (`cloud-run.tf`) | Everything else — scaling, CPU, volumes, service account, and the 6 baseline env vars it declares |

`cloud-run.tf` therefore lists **both** `image` and `env` in `lifecycle.ignore_changes`.
Without the `env` entry, any Terraform apply that touches the container template
reconciles it back to the file and **silently deletes every deploy-managed variable**.

> **Incident, 2026-08-29.** A CPU-throttling apply did exactly that: revision `00187`
> came up with 6 env vars instead of 15. Match-result syncing broke —
> `/api/internal/sync-matches` returned 503 every 5 minutes and the logs filled with
> `[odds] ODDS_API_KEY is not configured in production` — and email, admin roles and
> origin auth were down too. It went unnoticed for ~28h because nothing alerts on
> scheduler failures. Recovery was a re-run of `deploy.yml`.

**If runtime env vars ever go missing:** run `deploy.yml` (it now has a
`workflow_dispatch` trigger, or re-run the last successful run). It re-asserts every
variable from GitHub secrets. Do not hand-set them with `gcloud` — the next deploy
overwrites them anyway.

**Adding a new env var:** add it to `deploy.yml`'s `--set-env-vars`, not to
`cloud-run.tf` (which is ignored). Record it in [CURRENT_STATE.md](CURRENT_STATE.md).

## Alerting

Cloud Monitoring emails **danieljamesscreen@gmail.com** (`alert_email` in
`variables.tf`) on two conditions, defined in `infra/terraform/monitoring.tf`:

| Policy | Fires when | Why |
|--------|-----------|-----|
| `Cloud Scheduler job failed` | `resource.type="cloud_scheduler_job" AND severity>=ERROR` | Covers `sync-matches`, `round-reminders` and `warm-odds-cache` in one condition — broader and more durable than watching a specific endpoint path. |
| `Cloud Run 5xx responses` | `httpRequest.status>=500` on `the-syndicate-web`, except `/api/auth/error` | Catches user-facing regressions the scheduler alert would miss. |

Both are rate-limited to **one email per 30 minutes**, so a 5-minutely cron can't send
12 emails an hour during an outage. Both carry `documentation` with triage commands,
included in the alert email.

**Why `/api/auth/error` is excluded:** Auth.js always serves its "Configuration" error page
as a 500, and a GET to the POST-only `/api/auth/signin/credentials` or
`/api/auth/callback/credentials` redirects there, so vulnerability scanners set off the
alert (Dec 2026). A real auth misconfiguration, such as a missing secret, still alerts,
because `/api/auth/session` and the other auth endpoints return 500 themselves.

**Why log-match conditions, not metric conditions:** log matches return no data points,
so they avoid the per-point alerting charge, and `cloudscheduler.googleapis.com/*`
metrics are not published in this project (all 1,992 available metric descriptors were
checked) — only logs. Cost is currently **£0**: alerting is not yet billed, and log
volume is ~0.11 GB/month against a 50 GiB free allotment. If per-condition charging
begins it is roughly $0.10/condition/month.

> Added 2026-08-30 because of the 2026-08-29 env-wipe incident, which ran for ~28 hours
> undetected: `/api/internal/sync-matches` returned 503 every 5 minutes and the project
> had no notification channels or alert policies at all. The first thing to check when
> the scheduler alert fires is whether the Cloud Run service still has its full set of
> runtime env vars — if not, run `deploy.yml` to re-assert them.

## Cost optimization

At steady state the bill is roughly **two Cloud SQL instances plus whatever Cloud Run
is doing**. Cloud Run is only cheap when CPU is throttled — `min_instances = 0` alone is
**not** enough to guarantee it scales to zero.

> **Learned the hard way (Aug 2026):** the service ran with `--no-cpu-throttling` (CPU
> always allocated), set out-of-band via `gcloud` and not represented in Terraform. That
> pins an instance alive: `billable_instance_time` sat at exactly **86,400 s/day** (24h)
> serving only **~1-3 requests/min**, about **£36/month** — roughly 70% of the total GCP
> bill, and ~111x the equivalent Scorers service. Fixed by `cpu_idle = true` in
> `cloud-run.tf`. Verify with the query below before assuming Cloud Run is cheap.

### Check current spend

```bash
gcloud billing accounts list
gcloud billing budgets list --billing-account=BILLING_ACCOUNT_ID
```

In GCP Console → **Billing → Reports**, filter by service to confirm the Cloud SQL share.

**Check Cloud Run is actually scaling to zero** — this is the single highest-signal
number, and billing reports lag it by a day:

```bash
TOK=$(gcloud auth print-access-token)
curl -s -H "Authorization: Bearer $TOK" -G \
  "https://monitoring.googleapis.com/v3/projects/PROJECT_ID/timeSeries" \
  --data-urlencode 'filter=metric.type="run.googleapis.com/container/billable_instance_time"' \
  --data-urlencode "interval.startTime=$(date -u -v-7d +%Y-%m-%dT%H:%M:%SZ)" \
  --data-urlencode "interval.endTime=$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --data-urlencode 'aggregation.alignmentPeriod=86400s' \
  --data-urlencode 'aggregation.perSeriesAligner=ALIGN_SUM' \
  --data-urlencode 'aggregation.crossSeriesReducer=REDUCE_SUM'
```

Anything approaching **86,400 s/day means an instance is pinned 24/7**. At our traffic
the healthy figure is a few hundred to a few thousand seconds/day.

### Terraform defaults (`infra/terraform/`)

| Resource | Default | Cost impact |
|----------|---------|-------------|
| Cloud SQL | `db-f1-micro`, zonal, Enterprise | Main cost driver |
| PITR | Enabled in prod (`cloud-sql.tf`) | Adds storage cost |
| Backups | Enabled | Retention affects storage |
| Cloud Run | `min_instances = 0` | Scales to zero **only if `cpu_idle = true`** |
| Cloud Run CPU | `cpu_idle = true` (`cloud-run.tf`) | Request-based billing; usually inside the free tier |
| Cloud Run startup | `startup_cpu_boost = true` | Offsets cold starts from scaling to zero |

### Options to reduce cost

1. **Verify tier** — ensure prod is not on a larger tier than `db-f1-micro`.
2. **Disable PITR** — if point-in-time recovery is not needed, set `point_in_time_recovery_enabled = false` in `cloud-sql.tf`.
3. **Reduce backup retention** — lower `backup_retention_days` if acceptable.
4. **Migrate database** — Neon, Supabase, or Railway can be cheaper at low traffic; requires `DATABASE_URL` change and connection string updates in deploy.
5. **Keep Cloud Run at min 0 _and_ `cpu_idle = true`** — only raise `min_instances` if cold
   starts become a user-facing problem. Never set `--no-cpu-throttling` unless the app
   genuinely needs post-response background work; today it does not.
6. **Prune Artifact Registry** — done: `artifact-registry.tf` keeps the 5 most recent
   versions plus anything under 30 days, and deletes the rest. Every push to main
   publishes an image and nothing collected them, so the repo had reached ~11.7 GB.

**Do _not_ switch Cloud SQL from SSD to HDD.** Storage type is fixed at creation
([instance settings](https://cloud.google.com/sql/docs/postgres/instance-settings) marks
it non-modifiable, and `gcloud sql instances patch` has no `--storage-type` flag). Changing
`disk_type` in Terraform forces **destroy-and-recreate of the instance**, i.e. total data
loss. It would only be worth ~£1/month; not a trade worth making. `deletion_protection_enabled`
is on in prod, which would block the destroy — but do not rely on that as the safety net.

**Keep PITR enabled.** Disabling it saves roughly £1/month and drops recovery granularity
from any-point-in-time to the last daily backup (up to 24h of lost data). Not worth it for
a live app with real users.
7. **Change infra in Terraform, not `gcloud`** — the throttling bug above went unnoticed
   for months precisely because it lived only in the deployed service. `deploy.yml` does
   not pass any CPU flags, so `gcloud run deploy` preserves whatever Terraform sets.

App deploy and match sync are unaffected by DB tier changes — only connection string and migration step need updating.

## Data maintenance (prod corrections)

One-off fixes (solo test rounds, re-settle after a bug) use `apps/web/scripts/data-maintenance.ts`. **Always preview first** (default dry-run); add `--execute` to apply.

### Connect to Cloud SQL locally

1. Install [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/postgres/sql-proxy).
2. Start the proxy (instance name from Terraform output):
   ```bash
   cloud-sql-proxy PROJECT:REGION:INSTANCE
   ```
3. Fetch prod `DATABASE_URL` from Secret Manager and point `localhost` at the proxy port (usually `5432`):
   ```bash
   export DATABASE_URL="$(gcloud secrets versions access latest --secret=DATABASE_URL)"
   # Edit host in the URL to localhost if the secret uses the Cloud SQL socket form
   ```

### Common tasks

| Goal | Commands |
|------|----------|
| List your solo test accas | `npm run db:maintenance -- preview-solo-rounds --email you@example.com` |
| Delete solo test accas + reverse points | `npm run db:maintenance -- remove-solo-rounds --email you@example.com --execute` |
| Delete whole groups (e.g. test groups in prod) and reverse their legs out of personal stats | `npm run db:maintenance -- delete-groups --group-ids <id,id>` then `--execute --backup <file.json>` |
| Move a settled bet to another group (e.g. a solo acca placed in a shared group) | `npm run db:maintenance -- move-round --round-id <id> --to-group <inviteCode> --execute` — see below |
| Find a round by fixture | `npm run db:maintenance -- find-rounds Norway England` |
| Preview outcome fix (e.g. draw mis-resolved) | Deploy orientation fix first, then `npm run db:maintenance -- preview-resettle --round-id <id>` |
| Re-settle a settled round | `npm run db:maintenance -- resettle-round --round-id <id> --execute` |
| Refresh Match scores from football-data (e.g. after 90-min fix) | `npm run db:maintenance -- resync-matches --execute` |
| Verify `User.totalPoints` / `GroupMember.points` | `npm run db:maintenance -- reconcile-points` then `--execute` if needed |
| Rescore member legs after scoring-rule change | `npm run db:maintenance -- rescore-member-legs` then `--execute` |
| Preview duplicate same-fixture markets | `npm run db:maintenance -- preview-duplicate-markets` |
| Fix historical duplicate markets (keep earliest leg) | `npm run db:maintenance -- fix-duplicate-markets --execute` |
| Preview legs missing pick announcements (no betslip reactions) | `npm run db:maintenance -- preview-leg-announcements` |
| Backfill `leg_submitted` messages for those legs | `npm run db:maintenance -- backfill-leg-announcements --execute` |
| Preview legs with legacy whole-number line keys (e.g. `over_under_2`) | `npm run db:maintenance -- preview-line-keys` |
| Rewrite them to the tenths encoding, then `resettle-round` each settled round it lists | `npm run db:maintenance -- fix-line-keys --execute` |

### Backfill a leg missing from a locked round

`scripts/ops/backfill-missing-leg.ts` adds a leg to an already-locked round, for the case where the selection **is on the physical bookmaker slip** but never reached the database (e.g. a member locked out of their account at submission time). It deliberately bypasses the kickoff cutoff in `apps/web/src/lib/rounds/first-kickoff.ts`, so it must never be used to add a selection that was not actually struck with the bookmaker before kickoff.

Unlike the tasks above it is not part of `data-maintenance.ts` — it is run directly with `tsx`.

**Prerequisites — these are not permanent and must be re-added each time:**

1. `cloud-sql-proxy` installed and running (see [Connect to Cloud SQL locally](#connect-to-cloud-sql-locally)).
2. If driving this through Claude Code, the following rules must be present in `.claude/settings.local.json`. **They are intentionally removed after each use** — granting a session standing access to prod secrets is not a default worth leaving on:
   ```json
   "Bash(cloud-sql-proxy:*)",
   "Bash(gcloud secrets versions access latest --secret=DATABASE_URL:*)"
   ```
   Scope the secrets rule to `DATABASE_URL` rather than using a wildcard, which would expose `AUTH_SECRET`, `RESEND_API_KEY` and every other project secret.

The script passes `--local-proxy` to rewrite the secret's Cloud SQL socket host (`?host=/cloudsql/...`) to `127.0.0.1`, so no manual URL editing is needed:

```bash
DATABASE_URL="$(gcloud secrets versions access latest --secret=DATABASE_URL)" \
  npx tsx scripts/ops/backfill-missing-leg.ts --local-proxy \
    --invite-code ABCD1234 \
    --email member@example.com \
    --home "Stoke City" --away "Swansea City" \
    --fixture-id <odds-api-event-id> \
    --kickoff 2026-08-15T14:00:00Z \
    --leg-odds 1.72 \
    --set-last-name Donnelly
```

Dry run by default; append `--apply` to commit. Bookmaker is inherited from the round's existing legs (it aborts if they disagree). The new acca price defaults to the **locked price × the new leg's odds** rather than recomputing the product of legs — the locked value is what the slip was struck at — and `--slip-odds` overrides with the figure printed on the slip. `--set-last-name` updates `User.lastName` and the derived `User.name` together, since the latter is what appears on leaderboards.

After applying, verify independently: `Round.combinedOdds`, the leg's `matchId` (a `null` means no auto-settlement — settle by hand in `/admin/settlement`), and that `User.name` and `User.lastName` agree.

**Solo round** = every leg in the round belongs to that email (typical single-player test accas).

**Delete groups** removes each listed group with its members, bets, legs, chat and notification-log rows. Before deleting, it reverses every settled leg out of the owner's `User.totalPoints` / `legsWon` / `legsLost`, the same way `remove-solo-rounds` does. (Account-removal group deletion does not do this.) The dry run lists members and the per-person stats change. `--execute` requires `--backup <file.json>`, which gets a JSON dump of every deleted row including member names and emails, so keep it outside the repo.

**Move round** takes the round id from `preview-solo-rounds` (it prints group and bet number) and the destination group's invite code or id. It only moves **settled** rounds, and refuses unless every leg owner is already a member of the destination. In one transaction it moves each leg's `pointsAwarded` and won/lost count from the source `GroupMember` row to the destination one (`User` totals are unchanged). It places the bet chronologically in the destination's numbering, shifting later bets up, and closes the gap in the source unless `--keep-source-numbers` is passed. It also moves the bet's system chat messages and `NotificationLog.groupId`, deletes reactions on those messages from people outside the destination group, and sets `unlimitedLegs` to match the destination's size.

**Re-settle** reverses the old settlement, re-resolves legs from synced `Match` rows (with correct home/away alignment), then runs the normal settlement path again. Deploy the orientation fix before re-settling Norway vs England.

---

## DDoS & abuse protection

Cloudflare proxies `www.tikiacca.com` and absorbs volumetric (L3/L4) attacks on every plan. Two additional layers close the remaining gaps:

### 1. Origin bypass protection (`ORIGIN_AUTH_SECRET`)

The Cloud Run service is publicly invokable (`INGRESS_TRAFFIC_ALL` + `allUsers`), so the default `*.run.app` URL would otherwise let attackers skip Cloudflare entirely. When `ORIGIN_AUTH_SECRET` is set, the app middleware serves only requests carrying a matching `x-origin-auth` header, which Cloudflare adds to proxied traffic.

**Setup (one-time):**

1. Generate a secret: `openssl rand -hex 32`.
2. Cloudflare dashboard → your zone → **Rules → Transform Rules → Modify Request Header** → create rule "Origin auth": *All incoming requests* → **Set static** header `x-origin-auth` = the secret. Deploy.
3. Add the same value as GitHub secret `ORIGIN_AUTH_SECRET` and push (or redeploy) — `deploy.yml` passes it to Cloud Run.

**Order matters:** create the Cloudflare rule *before* setting the GitHub secret, or real traffic 403s between the two steps. Unset secret = check disabled (local dev needs nothing).

**Exempt paths** (reachable without the header): `/api/health` (uptime checks) and `/api/internal/*` — Cloud Scheduler calls the `run.app` URL directly; those routes have their own `CRON_SECRET` bearer auth.

**Rotation:** update the Transform Rule value first, then the GitHub secret, then redeploy.

**Google Search Console:** Prefer the property `https://www.tikiacca.com`. Expect **Page with redirect** for apex (`tikiacca.com`) and legacy domains (intentional 301s to www). Expect **Blocked due to access forbidden (403)** for direct `*.run.app` crawls — that is origin bypass protection working; do not “fix” by exposing Cloud Run without Cloudflare. Public marketing URLs must return 200 via Cloudflare (Transform Rule present). Self-canonicals live on public pages under `apps/web/src/app/`.

### 2. Auth rate limiting

App-level fixed-window limits (per instance, in-memory — `apps/web/src/lib/rate-limit.ts`; with `max_instances = 3` effective limits are up to 3×):

| Endpoint | Limit |
|----------|-------|
| Web sign-in (credentials `authorize`, before bcrypt) | 10 / 5 min / IP |
| `POST /api/auth/mobile/sign-in` | 10 / 5 min / IP (429 + `Retry-After`) |
| `POST /api/auth/sign-up` | 5 / hour / IP (429 + `Retry-After`) |

**Recommended Cloudflare rule (first line of defence):** zone → **Security → WAF → Rate limiting rules** (1 rule free): URI path starts with `/api/auth/` → 10 requests / 1 min per IP → Block for 1 min. This stops floods before they consume Cloud Run CPU at all.

**Residual risk (accepted at current scale):** a distributed L7 flood through Cloudflare can still saturate `max_instances = 3` and `db-f1-micro` — availability only, bounded cost. Revisit (Cloud Armor / bigger tiers) when real traffic justifies it.

## Rename cutover runbook (The Syndicate → Tiki Acca, July 2026)

Merging `rename/tiki-acca` into `main` deploys the new brand. Manual steps around the merge:

**Pre-merge (safe any time):**
1. Cloudflare zone `tikiacca.com`: proxied DNS to the same Cloud Run origin as the old zone, `www` canonical + apex 301, **Transform Rule** setting `x-origin-auth` (same `ORIGIN_AUTH_SECRET` value), WAF rate-limit rule on `/api/auth/*`.
2. Resend: verify `tikiacca.com` as a sending domain.
3. (Optional) register `tikiacca.uk` / `tikiacca.co.uk`.

**At merge:** merge branch → immediately update GitHub **variables** `NEXTAUTH_URL=https://www.tikiacca.com` and `EMAIL_FROM=Tiki Acca <notifications@tikiacca.com>` → the auto-deploy picks up brand + URLs together.

**Post-merge:**
4. Old zone `the-syndicate.uk`: bulk 301 → `https://www.tikiacca.com` preserving path + query (**keeps old invite links working**).
5. Terraform CI apply refreshes Cloud Scheduler targets (derives from the `NEXTAUTH_URL` variable).
6. Mobile: rebuild dev/test clients — new API URL, `tikiacca://` scheme, `com.tikiacca.app` identity. If EAS complains about the slug change (`tiki-acca`), re-link with `eas init`.
7. Local dev: update `.env.local` / `packages/database/.env` `DATABASE_URL` to `postgresql://tikiacca:tikiacca@localhost:5432/tiki_acca`, then `docker compose down && docker compose up -d && npm run db:migrate:deploy` (local DB data resets).
8. Sessions are host-scoped — everyone signs in again once. Expected.

## Future improvements

- Staging environment (deploy `develop` branch to separate Cloud Run service)
- Custom domain + Cloud DNS + managed SSL
- Cloud CDN in front of static assets
- Restrict CORS to known app origins (web + mobile)
- Cloud Run min instances > 0 to reduce cold starts
- Automated Cloud SQL backups and monitoring alerts

## Rollback

Cloud Run keeps previous revisions. Roll back instantly:

```bash
gcloud run services update-traffic the-syndicate-web --to-revisions REVISION=100
```
