# Build Progress & Acceptance Matrix

- **Last updated:** 2026-12-24 (all 3 Bonus features, security hardening, innings-transition fix, and local Playwright E2E complete!)
- **Tools discovered:** **PostgreSQL 18.3** running locally (`postgresql-x64-18`, port `5432`, databases `krikbuzz` and `krikbuzz_test`), **Google Chrome** (Playwright `PW_CHANNEL=chrome`), **WSL2 Ubuntu**, and SHA-256 verified **Docker Desktop 4.103.0** installer downloaded to `E:\Docker\Docker Desktop_4.103.0_Machine_X64_exe_en-US.exe` (pending Admin UAC install into `E:\Docker\App` & `E:\Docker\WSL`). **Gitleaks** runs via GitHub Actions CI.

| Milestone / Item | Implemented | Verified Locally | Verified Live | Blockers / Notes |
| --- | --- | --- | --- | --- |
| P0 Scaffold, configs, Docker, CI (`PG_SSL=auto`), secret scan | Yes | Yes (`secret-scan`, `db:migrate`, `db:seed`, `0` audit vulns) | No | CI runs `npm ci`, Gitleaks, `npm audit`, CodeQL |
| M1 Auth & Roles (`server/src/auth/service.ts`) | Yes | **Yes** (HS256, DB role + `token_version`, dummy hash, `IP+email` throttle) | No | Live check on 26 Dec |
| M2 Cricket Engine, Lossless Archive & Hot Cache | Yes | **Yes** (`43/43` unit incl. innings-transition clear + live `demo` 2,467 ms max gap) | No | Live check on 26 Dec |
| M3 Realtime WS Hub (paginated across archive + live) | Yes | **Yes** (50-client 1,650 pairs 0 miss/dup/OOO, p95 15 ms, max 57 ms + 10-client reconnect 700 pairs) | No | Public WSS 50-client test on 26 Dec |
| M4 Predictions & Leaderboard | Yes | **Yes** (17/17 unit + concurrent `[201, 409]` + locked-over `409`) | No | Live check on 26 Dec |
| M5 Moderated Fan Chat (`422` / `local-fallback` / `503`) | Yes | **Yes** (NFKC/zero-width strip, Postgres `422` & rolling `429`, XSS inert) | No | Live check on 26 Dec |
| M6 Grounded AI (durable all-balls jobs, TTL, reserved lane) | Yes | **Yes** (Groq `openai/gpt-oss-20b` smoke tested; `125` balls upgraded under `50/50` commentary cap; `LLM_DAILY_BUDGET=0` fallback tested) | No | Set private `LLM_API_KEY` on host only |
| M7 Broadcast UI (Light/Dark, 3D ball, Glove Drawers) | Yes | **Yes** (Playwright `360x740`, `390x844`, `1440x900`; stable hero key fixes ball drag reset) | No | Incognito live check on 26 Dec |
| Security Hardening Pass | Yes | **Yes** (`docs/SECURITY.md`, strict CSP `script-src 'self'`, `10KB`/`2KB` caps, `0` vulns, DOM XSS E2E) | No | Live header check on 26 Dec |
| G1 Two-Node Redis Scale | Yes | Typecheck/build only | No | Run Admin Docker install on `E:\Docker`, then `docker compose --profile scale up --build -d` |
| G2 Innings Summaries | Yes | **Yes** (unit + reserved lane) | No | Live innings flip check on 26 Dec |
| Bonus: Offline PWA Scorecard | **Yes** | **Yes** (`192`/`512`/`maskable` PNGs, shortcuts `/?open=play`/`/?open=talk`, `sw.js` `krikbuzz-shell-v3` precaching `/assets/*` with `{ ignoreVary: true }`, manual `SKIP_WAITING` update banner, `"Offline · last updated at seq N"` Playwright reload test) | No | HTTPS DevTools + Lighthouse check on 26 Dec |
| Bonus: Voice Ask (`en-IN`, `hi-IN`, `mr-IN`) | **Yes** | **Yes** (editable transcript, language picker, `speechSynthesis` speak toggle, Firefox unsupported-browser message, HTTP `200` grounded `/ask` E2E) | No | Live HTTPS mic check on 26 Dec |
| Bonus: Wicket Web Push | **Yes** | **Yes** (local VAPID keys in gitignored `.env`, `GET /api/push/config`, admin-only audited `POST /api/push/test` integration test `401`/`403`/`400`/`200`, `PushBell` UI hiding test button from non-admins) | No | Real browser push delivery on HTTPS on 26 Dec |

## Remaining Work (Scheduled for 26 Dec)

- Install Docker Desktop on `E:\` via Admin PowerShell (optional for G1 two-instance Redis test).
- Deploy to always-on HTTPS host + managed Postgres (`Render Free` + `Aiven Free Postgres`, `PG_SSL=auto`, `PG_POOL_MAX=10`, UptimeRobot 10-min ping to `/api/health`).
- Configure private host env vars (`JWT_SECRET`, `LLM_API_KEY` or `LLM_DAILY_BUDGET=0`, fresh `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` — **never** put secrets in GitHub).
- Run `contract`, 50-client WSS `loadtest`, incognito walkthrough, Lighthouse PWA, and live push delivery on the public URL; update `README.md` and submit before **Sun 27 Dec, 11:59 PM IST**.
