# Build Progress & Acceptance Matrix

- **Last updated:** 2026-12-25 (pre-deployment sync complete; **5/5 consecutive commit days** achieved: 21, 22, 23, 24, 25 Dec!)
- **Tools ready:** **PostgreSQL 18.3** running locally (`krikbuzz` / `krikbuzz_test`), **Google Chrome** (Playwright `PW_CHANNEL=chrome`), **WSL2 Ubuntu**, SHA-256 verified **Docker Desktop 4.103.0** installer on `E:\Docker\`, and **GitHub Actions CI + Gitleaks + CodeQL** passing on `main`.

| Milestone / Item | Implemented | Verified Locally | Verified Live | Blockers / Notes |
| --- | --- | --- | --- | --- |
| P0 Scaffold, Dockerfile, `render.yaml`, CI, secret scan | Yes | **Yes** (`secret-scan`, `0` audit vulns, CI green) | No | Deploy Blueprint tomorrow (26 Dec) |
| M1 Auth, Roles, Admin Login tab, Profile Menu | Yes | **Yes** (HS256, `token_version`, dummy hash, dedicated `Admin Login` redirect, opaque `ProfileMenu`) | No | Live check on 26 Dec |
| M2 Cricket Engine, Lossless Archive & Hot Cache | Yes | **Yes** (`43/43` unit + **6 archived games / 1,485 balls / `12.0×` gzip proof**) | No | Live check on 26 Dec |
| M3 Realtime WS Hub & StrictMode Fix | Yes | **Yes** (50-client 1,650 pairs 0 miss/dup/OOO, max 57 ms + 10-client reconnect + `since=0` storm fixed) | No | Public WSS 50-client test on 26 Dec |
| M4 Predictions & Leaderboard | Yes | **Yes** (17/17 unit + concurrent `[201, 409]` + locked-over `409`) | No | Live check on 26 Dec |
| M5 Moderated Fan Chat & Clear Chat | Yes | **Yes** (`422` / `429` / `local-fallback`, XSS inert w/ cleanup, `Clear my view` + admin `DELETE /chat`) | No | Live check on 26 Dec |
| M6 Grounded AI (durable all-balls jobs, TTL, lanes) | Yes | **Yes** (Groq `openai/gpt-oss-20b` smoke tested; `400` `ai_complete` balls; `LLM_DAILY_BUDGET=0` clean fallback) | No | Set private `LLM_API_KEY` on host only |
| M7 Broadcast UI, Ball Physics, Glove Drawers, Admin Console | Yes | **Yes** (`37/37` live Chrome QA, Light/Dark themes, `Hide text / Pause`, redesigned Admin Console) | No | Incognito live check on 26 Dec |
| Security Hardening Pass | Yes | **Yes** (`docs/SECURITY.md`, strict CSP `script-src 'self'`, `10KB`/`2KB` caps, `0` vulns, DOM XSS E2E) | No | Live header check on 26 Dec |
| G1 Two-Node Redis Scale | Yes | Typecheck/build only | No | Optional Docker install on `E:\Docker` |
| G2 Innings Summaries | Yes | **Yes** (unit + live innings transition verified) | No | Live check on 26 Dec |
| Bonus: Offline PWA Scorecard | **Yes** | **Yes** (`192`/`512`/`maskable` PNGs, shortcuts, `krikbuzz-shell-v3`, `SKIP_WAITING` banner, offline reload verified) | No | HTTPS DevTools + Lighthouse on 26 Dec |
| Bonus: Voice Ask (`en-IN`, `hi-IN`, `mr-IN`) | **Yes** | **Yes** (editable transcript, language picker, speak toggle, Firefox unsupported notice, `/ask` `200` E2E) | No | HTTPS mic check on 26 Dec |
| Bonus: Wicket Web Push | **Yes** | **Yes** (VAPID in gitignored `.env`, `GET /api/push/config`, admin audited `POST /api/push/test`, opaque `PushBell`, confirmed active locally) | No | Real HTTPS push delivery on 26 Dec |

## Remaining Step Before Submission (Sun 27 Dec, 11:59 PM IST)

- Deploy via [render.yaml](../render.yaml) (Render Free Web Service, no card) + **Aiven Free PostgreSQL** (`1 GB`, no expiry, no card, `PG_SSL=auto`, `PG_POOL_MAX=10`) + UptimeRobot 10-min ping to `/api/health`.
- Paste private host env vars (`DATABASE_URL`, fresh `JWT_SECRET`, `PUBLIC_ORIGIN`, `CORS_ORIGINS`, `LLM_API_KEY` on Free plan with `LLM_DAILY_BUDGET=50` split `25/25`, fresh `VAPID_*` keys).
- Run `npm run contract`, 50-client WSS `loadtest`, incognito walkthrough, Lighthouse PWA, and HTTPS Web Push on the live URL; paste the live URL into `README.md` and submit before **Sun 27 Dec, 11:59 PM IST**.
