# Verification Report

> Every result below reflects commands actually executed in this workspace against live local **PostgreSQL 18.3** and **Google Chrome** (via Playwright). No test, timing, screenshot, or deployment result has been fabricated.

## Environment

- **Last updated:** 2026-12-24
- **OS:** Windows 11 (PowerShell 5.1)
- **Node / npm / Git:** `v24.12.0` / `11.6.2` / `2.56.1.windows.2`
- **Database:** Local PostgreSQL 18.3 (`localhost:5432`, databases `krikbuzz` and `krikbuzz_test`; `PG_SSL=false` for local dev). All 3 migrations applied (`001_init.sql`, `002_archive_and_ai_lanes.sql`, `003_security_hardening.sql`).
- **Docker Desktop:** SHA-256 verified installer downloaded via `winget` to `E:\Docker\Docker Desktop_4.103.0_Machine_X64_exe_en-US.exe` (`591 MB`); target folders `E:\Docker\App` and `E:\Docker\WSL` created. Pending elevated Admin install by user.
- **Still pending locally / live:** G1 two-instance Redis + Nginx Docker run, Gitleaks CLI (runs in GitHub Actions CI), and public HTTPS/WSS deployment (scheduled for 26 Dec 2026) with live 50-client WS & HTTPS bonus checks.

## Checks Passed Locally (Real Evidence)

| Check | Command | Real Measured Result |
| --- | --- | --- |
| Secret scan | `npm run secret-scan` | Passed (built-in scanner; Gitleaks runs in CI) |
| Bundle & source secret check | `Select-String` on `client/dist/assets/*.js` & `client/src` | **`DIST_SECRET_HITS=0`**, **`CLIENT_VITE_SECRET_HITS=0`** |
| Dependency audit | `npm audit --audit-level=high` | **Passed — `0` vulnerabilities** (`zod@4.6.7`, `vitest@5.1.2`) |
| Typecheck | `npm run typecheck` | **Passed — `0` errors** (`shared`, `server`, `client`) |
| Lint | `npm run lint` | **Passed — `0` errors, `0` warnings** |
| Unit tests | `npm test` | **Passed — `7/7` files, `43/43` tests** (incl. `bonus.test.ts`, `security.test.ts`, `predictions.test.ts`, `cricket.test.ts`, `liveReducer.test.ts`, `ai-and-moderation.test.ts`, `history-and-ssl.test.ts`) |
| Postgres integration tests | `npm run test:integration` | **Passed — `2/2` files, `10/10` tests** (auth/roles, `demo` pause `403`, `step` `200`, concurrent `[201, 409]`, locked-over `409`, chat `422` & rolling `429`, `hasMore`/`nextSince` + gzip archive, WS replay race, strict Helmet CSP/CORS/Origin, `413`/`400`/`1009`/`1008`, SQLi & zero-width strip, admin-only audited `POST /api/push/test`) |
| Production build | `npm run build` | **Passed** (`shared`, `server`, `client` Vite build in `4.81s`–`5.17s`) |
| Black-box contract suite | `npm run contract -- --url http://127.0.0.1:3001` | **Passed** — all required endpoints, `ball`/`ballInOver`/`deliveryInOver`, `hasMore`/`nextSince`, auth `401`/`403`, chat `422`, Ask |
| Playwright Glove Drawers E2E | `npx playwright test tests/e2e/glove-drawers.spec.ts --project=desktop-1440` (`PW_CHANNEL=chrome`) | **Passed — `3/3` tests** (`1440x900`, `360x740`, `390x844`; both gloves draggable in sync, zero overflow, single-mount IDs, chat reconnect) |
| Playwright DOM XSS E2E | `npx playwright test tests/e2e/security-xss.spec.ts --project=desktop-1440` (`PW_CHANNEL=chrome`) | **Passed — `1/1` test** (`<script>` & `<img onerror=...>` rendered inertly in Chat & Ask; `__xssFired === 0`) |
| Playwright Bonus Features E2E | `npx playwright test tests/e2e/bonus-features.spec.ts --project=desktop-1440` (`PW_CHANNEL=chrome`) | **Passed — `3/3` tests** (PNG `192`/`512`/`maskable` icons, `/?open=play` shortcut, first-visit offline SW cache `krikbuzz-shell-v3` reload with `"Offline · last updated at seq"` banner, Voice Ask `en-IN`/`hi-IN`/`mr-IN` + unsupported notice + HTTP `200` grounded `/ask`, Push Bell dialog hiding admin test button for non-admins) |
| Groq live smoke verification | Local `.env` against `https://api.groq.com/openai/v1` (`openai/gpt-oss-20b`) | Verified — `50/50` commentary calls (`30` succeeded → `125` balls upgraded to `ai_complete`, `20` pre-fix `LLM_HTTP_400`, `1,420` `skipped_budget`, `0/40` reserved lane used, `125 / 1,977 = 6.3%` real AI coverage) |
| 50-client live WS benchmark (80s) | `npm run loadtest -- --url http://127.0.0.1:3000 --clients 50 --seconds 80` | **Passed** — 33 deliveries, **1,650 pairs**, **0 missing**, **0 duplicate**, **0 out-of-order**, max gap **2,467 ms**, latency **min 4 / p50 9 / p95 15 / p99 37 / max 57 ms** |
| 50-client WS + 10-client reconnect (35s) | `npm run loadtest -- --url http://127.0.0.1:3000 --clients 50 --seconds 35 --reconnect 10` | **Passed** — 14 deliveries, **700 pairs**, **0 missing**, **0 duplicate**, **0 out-of-order**, max gap **2,469 ms**, latency **min 7 / p50 12 / p95 18 / p99 23 / max 33 ms** |

Raw local load-test outputs saved at [loadtest-local.txt](loadtest-local.txt) and [loadtest-reconnect-local.txt](loadtest-reconnect-local.txt). Bonus UI screenshots saved under [screenshots/](screenshots/).

## Real Bugs Caught & Fixed During Verification

- **Service worker offline `Vary: Origin` cache miss:** On first offline reload, `caches.match(req)` returned miss for Vite's `<script type="module" crossorigin>` and CSS chunks even though `krikbuzz-shell-v2` contained all 14 files. Fixed in `client/public/sw.js` (`krikbuzz-shell-v3`) by parsing `/index.html` `/assets/*.js|css|woff2` during `install` and matching `url.pathname` with `{ ignoreVary: true, ignoreSearch: true }`. Verified via Playwright Chrome offline reload.
- **`Inn 1 → Inn 2` stale crease players & hero ball drag reset:** `liveReducer.ts` now clears stale `striker`/`nonStriker`/`currentBowler` immediately on innings/cycle change while `useMatchSocket.ts` triggers `refreshSnapshot()`. `MatchHero.tsx` keeps `<section key={snapshot.id}>` stable and animates flashes on a dedicated overlay so dragging the 3D ball never resets on `4`/`6`/`W`.

## Pending Live / External Checks (Not Yet Verified)

| Check | Why Pending | Next Step |
| --- | --- | --- |
| Public deployed HTTPS/WSS URL | Scheduled for 26 Dec 2026 | Deploy on Render Free + Aiven Free Postgres (`PG_SSL=auto`, `PG_POOL_MAX=10`) + UptimeRobot 10-min ping; set private env vars (never commit `LLM_API_KEY` or `VAPID_PRIVATE_KEY` to GitHub) |
| Live 50-client WSS & contract suite | Needs public URL | Run `npm run contract -- --url <LIVE_URL>` and `npm run loadtest -- --url <LIVE_URL> --clients 50 --seconds 90` |
| Live HTTPS Web Push delivery & Lighthouse PWA | Needs HTTPS origin | Test Bell opt-in + admin test push + real wicket push + Lighthouse PWA/accessibility on live URL |
| G1 two-instance Redis + Nginx scale test | Needs Docker Desktop installed on `E:\` | Install `E:\Docker\Docker Desktop_4.103.0_Machine_X64_exe_en-US.exe` from Admin PowerShell (`--installation-dir=E:\Docker\App --wsl-default-data-root=E:\Docker\WSL`), then run `docker compose --profile scale up --build -d` |
