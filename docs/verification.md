# Verification Report

> Every result below reflects commands actually executed in this workspace against live local **PostgreSQL 18.3** and **Google Chrome** (via Playwright). No test, timing, screenshot, or deployment result has been fabricated.

## Environment

- **Last updated:** 2026-12-25
- **OS:** Windows 11 (PowerShell 5.1)
- **Node / npm / Git:** `v24.12.0` / `11.6.2` / `2.56.1.windows.2`
- **Database:** Local PostgreSQL 18.3 (`localhost:5432`, databases `krikbuzz` and `krikbuzz_test`; `PG_SSL=false` locally). All 3 migrations applied (`001_init.sql`, `002_archive_and_ai_lanes.sql`, `003_security_hardening.sql`).
- **Docker Desktop:** SHA-256 verified installer downloaded via `winget` to `E:\Docker\Docker Desktop_4.103.0_Machine_X64_exe_en-US.exe` (`591 MB`); target folders `E:\Docker\App` and `E:\Docker\WSL` created. Pending elevated Admin install by user.
- **GitHub Actions CI & CodeQL:** Green on `main` (includes `npm ci`, full-history Gitleaks scan, `npm audit --audit-level=high`, Postgres 17 service container integration tests, build, and CodeQL JS/TS analysis).
- **Real Archive Proof (live local Postgres):** **6 finished games (`1,485` balls)** gzip-compressed losslessly from **`721.4 KB` → `60.2 KB` (`12.0×`, `92% smaller`)** with zero deliveries deleted.

## Checks Passed Locally (Real Evidence)

| Check | Command | Real Measured Result |
| --- | --- | --- |
| Secret scan | `npm run secret-scan` | Passed (built-in scanner; Gitleaks passes in GitHub Actions CI) |
| Bundle & source secret check | `Select-String` on `client/dist/assets/*.js` & `client/src` | **`DIST_SECRET_HITS=0`**, **`CLIENT_VITE_SECRET_HITS=0`** |
| Dependency audit | `npm audit --audit-level=high` | **Passed — `0` vulnerabilities** (`zod@4.6.7`, `vitest@5.1.2`) |
| Typecheck | `npm run typecheck` | **Passed — `0` errors** (`shared`, `server`, `client`) |
| Lint | `npm run lint` | **Passed — `0` errors, `0` warnings** |
| Unit tests | `npm test` | **Passed — `7/7` files, `43/43` tests** (`bonus.test.ts`, `security.test.ts`, `predictions.test.ts`, `cricket.test.ts`, `liveReducer.test.ts`, `ai-and-moderation.test.ts`, `history-and-ssl.test.ts`) |
| Postgres integration tests | `npm run test:integration` | **Passed — `2/2` files, `11/11` tests** (auth/roles, `demo` pause `403`, `step` `200`, concurrent `[201, 409]`, locked-over `409`, chat `422`/`429`, `hasMore`/`nextSince` + gzip archive, WS replay race, Helmet CSP/CORS/Origin, `413`/`400`/`1009`/`1008`, SQLi & zero-width strip, admin-only audited `POST /api/push/test` and `DELETE /api/matches/:id/chat`) |
| Production build | `npm run build` | **Passed** (`shared`, `server`, `client` Vite build) |
| Black-box contract suite | `npm run contract -- --url http://127.0.0.1:3001` | **Passed** — all required endpoints, `ball`/`ballInOver`/`deliveryInOver`, `hasMore`/`nextSince`, auth `401`/`403`, chat `422`, Ask |
| Full 37-point Chrome QA (`localhost:3000`) | Playwright Google Chrome across anon, fan, admin, and `390x844` offline PWA | **Passed — `37/37` checks, `0` console errors, `0` page errors, `0` unexpected HTTP ≥ 400 errors** (live WS advancing, bowler sync, `Hide text / Pause`, `Scorecard`, `Insights`, Voice Ask grounded + refusal, Light/Dark opaque `PushBell`, `GloveDrawers`, `/matches`, signup `role=admin` ignored, `422` chat block, `Clear my view` + `Show N`, fan `/admin` `Forbidden`, admin `demo` pause `403`, `Step 1 ball`, offline PWA reload) |
| Playwright E2E specs | `glove-drawers`, `security-xss`, `bonus-features` (`PW_CHANNEL=chrome`) | **Passed** (`3/3` Glove Drawers, `1/1` DOM XSS w/ auto-cleanup, `3/3` Bonus Features) |
| Dedicated Admin Login & Profile Menu | Live Chrome check on `:5173` / `:3000` | **Passed** — padded `"  admin@krikbuzz.demo  "` trimmed and redirected straight to `/admin`; `ProfileMenu` hides Admin link from fans, shows email/role/Sign out in solid opaque popover |
| Groq live smoke verification | Local `.env` (`openai/gpt-oss-20b`) | Verified — **`400` `ai_complete` balls** recorded in local Postgres under budget cap (`14.1%`–`16.5%` real coverage across `2,426`–`2,841` balls) |
| 50-client live WS benchmark (80s) | `npm run loadtest -- --url http://127.0.0.1:3000 --clients 50 --seconds 80` | **Passed** — 33 deliveries, **1,650 pairs**, **0 missing**, **0 duplicate**, **0 out-of-order**, max gap **2,467 ms**, latency **min 4 / p50 9 / p95 15 / p99 37 / max 57 ms** |
| 50-client WS + 10-client reconnect (35s) | `npm run loadtest -- --url http://127.0.0.1:3000 --clients 50 --seconds 35 --reconnect 10` | **Passed** — 14 deliveries, **700 pairs**, **0 missing**, **0 duplicate**, **0 out-of-order**, max gap **2,469 ms**, latency **min 7 / p50 12 / p95 18 / p99 23 / max 33 ms** |

Raw local load-test outputs saved at [loadtest-local.txt](loadtest-local.txt) and [loadtest-reconnect-local.txt](loadtest-reconnect-local.txt).

## Real Bugs Caught & Fixed

- **React `StrictMode` orphan `since=0` WebSocket storm:** Mount #1's async `refreshSnapshot()` resumed after Mount #2 flipped shared `mountedRef` back to `true`, opening an orphan socket streaming from `seq 0`. Fixed in `client/src/lib/useMatchSocket.ts` with a per-effect `cancelled` flag, synchronous `snap.lastSeq` passing, and active socket close before reconnect.
- **Service worker offline `Vary: Origin` cache miss:** Fixed in `client/public/sw.js` (`krikbuzz-shell-v3`) by precaching `/index.html`'s `/assets/*.js|css|woff2` bundles during `install` and matching `url.pathname` with `{ ignoreVary: true, ignoreSearch: true }`.
- **Stale `BOWLING ·` name & `Inn 1 → Inn 2` crease players:** `liveReducer.ts` switches `currentBowler.name` immediately on delivery bowler change and clears stale crease players on innings/cycle change while `useMatchSocket.ts` runs lightweight `refreshMatchOnly()` on bowler change, wicket, end-of-over, and innings/cycle flip.
- **Mid-drag 3D ball remount on `4`/`6`/`W`:** Moved flash animation onto a dedicated overlay inside `MatchHero.tsx` so `<section key={snapshot.id}>` stays stable.
- **Popover bleed-through:** Added opaque `--popover-bg` (`#fffdfb` light, `#0d1833` dark) for `PushBell`, `ProfileMenu`, and `ChatPanel` inline dialogs.

## Live Production Verification (`https://krikbuzz-live-wkq3.onrender.com`)

Deployed **2026-12-25** on **Render Free Web Service** (Docker, Singapore, `0.1 CPU / 512 MB RAM`, commit `3055b81`) paired with **Aiven Free PostgreSQL** (`free-1-1gb`, 1 GB, `PG_SSL=true`, `PG_SSL_REJECT_UNAUTHORIZED=false`, `PG_POOL_MAX=10`, `?sslmode=require` removed from `DATABASE_URL`). All 3 migrations (`001_init.sql`, `002_archive_and_ai_lanes.sql`, `003_security_hardening.sql`) and idempotent seed ran automatically on boot.

| Check | Command / Target | Real Measured Result |
| --- | --- | --- |
| Health & Security Headers | `GET /api/health` | **200 `{ "status": "ok" }`**, strict CSP (`script-src 'self'; connect-src 'self' https://krikbuzz-live-wkq3.onrender.com wss://krikbuzz-live-wkq3.onrender.com`), HSTS, `nosniff`, `X-Frame-Options: SAMEORIGIN` |
| Static & PWA Assets | `/`, `/manifest.webmanifest`, `/sw.js`, 3 PNG icons | **All 200** with exact MIME types (`manifest+json`, `text/javascript`, `image/png`) |
| Push Config | `GET /api/push/config` | **200 `{ "enabled": true }`** (fresh VAPID keys configured privately on Render) |
| Black-box Contract Suite | `npm run contract -- --url https://krikbuzz-live-wkq3.onrender.com` | **Passed** — health, matches, balls pagination/aliases, signup role-escalation ignored, dup `409`, `401`/`403`, prediction submit + `409` dup, leaderboard, chat `201` + `422` abuse block, grounded Ask `200` |
| Live 10-client Reconnect Replay (45s) | `node scripts/loadtest.mjs --url https://krikbuzz-live-wkq3.onrender.com --clients 15 --seconds 45 --reconnect 10` | **PASSED all thresholds (`EXIT=0`)** — 18 deliveries, **270 pairs**, **0 missing**, **0 duplicate**, **0 out-of-order**, max gap **2,537 ms**, latency **min 311 / p50 347 / p95 473 / p99 498 / max 635 ms** (clock offset `25 ± 56 ms`) |
| Live 50-client WS Fan-Out (90s, concurrent w/ QA) | `node scripts/loadtest.mjs --url https://krikbuzz-live-wkq3.onrender.com --clients 50 --seconds 90` | **0 drops (`EXIT=1` on 1,000 ms strict max)** — 36 deliveries, **1,800 pairs**, **0 missing/dup/OOO**, max gap **2,538 ms**, latency **min 305 / p50 355 / p95 706 / p99 1,552 / max 1,595 ms** |
| Live 50-client WS Fan-Out (90s, isolated) | `node scripts/loadtest.mjs --url https://krikbuzz-live-wkq3.onrender.com --clients 50 --seconds 90` | **0 drops (`EXIT=1` by 57 ms on strict max)** — 36 deliveries, **1,800 pairs**, **0 missing/dup/OOO**, max gap **2,581 ms**, latency **min 319 / p50 388 / p95 571 / p99 1,046 / max 1,057 ms** (clock offset `22 ± 49 ms`). *Note:* `ball.ts` is stamped at transaction **start** before 6–7 remote Aiven Postgres RTTs (~`300–320 ms`) plus India→Singapore TLS RTT on Render's `0.1 CPU` Free Tier. |
| Live Chrome QA (`1440×900` + `390×844`) | Browser verification against live URL | **Passed** — `Live` badge green, `Seq #51 → #80` ticking, `0` failed requests (`101/101` `200`/`304`), `0` uncaught JS errors, Light/Dark themes, Glove Drawers (`PLAY`/`TALK`), opaque Push Bell popover, Admin Login → `/admin`, Profile menu Sign out. *(1 harmless browser intervention: `navigator.vibrate` blocked before user gesture.)* |
| Live Groq AI & Budget Guard | Live `/admin` telemetry (`openai/gpt-oss-20b`) | Verified — at `seq #117`: **`26` `ai_complete` balls (`22.2%` real coverage)**, commentary lane capped cleanly at **`25/25`**, reserved lane at **`1/25`** (`skipped_budget: 81`) |
| Live HTTPS Offline PWA Reload | Playwright Chrome (`390×844`, `setOffline(true)` + reload) | **Passed** — `scrollWidth: 390 === innerWidth: 390` (`overflow: false`), SW `activated` at scope `https://krikbuzz-live-wkq3.onrender.com/`, cache `krikbuzz-shell-v3`, offline reload rendered cached scorecard + `"Offline · last updated at seq 161..."` banner |

## Remaining Optional / Manual Checks

| Check | Status | Next Step |
| --- | --- | --- |
| Keep-awake uptime monitor | Recommended before 31 Jan | Point UptimeRobot (free, 5-min HTTP check) at `https://krikbuzz-live-wkq3.onrender.com/api/health` |
| Remove stale CORS origin | Minor cleanup | Optionally remove unused `https://krikbuzz-live.onrender.com` from Render `CORS_ORIGINS` (keep `https://krikbuzz-live-wkq3.onrender.com`) |
| Real device Web Push & Voice mic | Manual browser check | Opt in via Bell on live HTTPS URL + send admin test push; test mic dictation on Chrome/Android |
| G1 two-instance Redis + Nginx scale test | Needs Docker Desktop on `E:\` | Install `E:\Docker\Docker Desktop_4.103.0_Machine_X64_exe_en-US.exe` from Admin PowerShell (`--installation-dir=E:\Docker\App --wsl-default-data-root=E:\Docker\WSL`), then run `docker compose --profile scale up --build -d` |
