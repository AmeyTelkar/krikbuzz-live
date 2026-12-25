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

## Pending Live / External Checks (Scheduled 26 Dec)

| Check | Why Pending | Next Step |
| --- | --- | --- |
| Public deployed HTTPS/WSS URL | Scheduled for 26 Dec 2026 | Deploy via [render.yaml](../render.yaml) (Render Free Web Service) + Aiven Free Postgres (`PG_SSL=auto`, `PG_POOL_MAX=10`) + UptimeRobot 10-min ping to `/api/health` |
| Live 50-client WSS & contract suite | Needs public URL | Run `npm run contract -- --url <LIVE_URL>` and `npm run loadtest -- --url <LIVE_URL> --clients 50 --seconds 90` |
| Live HTTPS Web Push & Lighthouse PWA | Needs HTTPS origin | Test Bell opt-in + admin test push + real wicket push + Lighthouse PWA/accessibility on live URL |
| G1 two-instance Redis + Nginx scale test | Needs Docker Desktop installed on `E:\` | Install `E:\Docker\Docker Desktop_4.103.0_Machine_X64_exe_en-US.exe` from Admin PowerShell (`--installation-dir=E:\Docker\App --wsl-default-data-root=E:\Docker\WSL`), then run `docker compose --profile scale up --build -d` |
