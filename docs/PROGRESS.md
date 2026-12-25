# Build Progress & Acceptance Matrix

- **Last updated:** 2026-12-25 (LIVE at `https://krikbuzz-live-wkq3.onrender.com`; **5/5 consecutive commit days** achieved: 21, 22, 23, 24, 25 Dec!)
- **Tools ready:** **PostgreSQL 18.3** running locally (`krikbuzz` / `krikbuzz_test`), **Google Chrome** (Playwright `PW_CHANNEL=chrome`), **WSL2 Ubuntu**, SHA-256 verified **Docker Desktop 4.103.0** installer on `E:\Docker\`, and **GitHub Actions CI + Gitleaks + CodeQL** passing on `main`.

| Milestone / Item | Implemented | Verified Locally | Verified Live | Blockers / Notes |
| --- | --- | --- | --- | --- |
| P0 Scaffold, Dockerfile, `render.yaml`, CI, secret scan | Yes | **Yes** (`secret-scan`, `0` audit vulns, CI green) | **Yes** | Live on Render Free Docker + Aiven Free Postgres |
| M1 Auth, Roles, Admin Login tab, Profile Menu | Yes | **Yes** (HS256, `token_version`, dummy hash, dedicated `Admin Login` redirect, opaque `ProfileMenu`) | **Yes** | Live contract `401`/`403` + Admin Login + Profile Sign out verified |
| M2 Cricket Engine, Lossless Archive & Hot Cache | Yes | **Yes** (`43/43` unit + **6 archived games / 1,485 balls / `12.0×` gzip proof**) | **Yes** | Live `demo` advancing on Aiven Postgres (`001`-`003` applied) |
| M3 Realtime WS Hub & StrictMode Fix | Yes | **Yes** (50-client 1,650 pairs 0 miss/dup/OOO, max 57 ms + 10-client reconnect + `since=0` storm fixed) | **Yes** | Live 50-client 1,800 pairs 0 miss/dup/OOO (`p50 388`, `p95 571`, `max 1,057 ms`); reconnect `max 635 ms` |
| M4 Predictions & Leaderboard | Yes | **Yes** (17/17 unit + concurrent `[201, 409]` + locked-over `409`) | **Yes** | Live contract prediction submit + `409` duplicate verified |
| M5 Moderated Fan Chat & Clear Chat | Yes | **Yes** (`422` / `429` / `local-fallback`, XSS inert w/ cleanup, `Clear my view` + admin `DELETE /chat`) | **Yes** | Live contract `201` approved + `422` abusive block verified |
| M6 Grounded AI (durable all-balls jobs, TTL, lanes) | Yes | **Yes** (Groq `openai/gpt-oss-20b` smoke tested; `400` `ai_complete` balls; `LLM_DAILY_BUDGET=0` clean fallback) | **Yes** | Live Groq `26` `ai_complete` balls (`25/25` comm, `1/25` rsv, `22.2%`) + Ask `200` |
| M7 Broadcast UI, Ball Physics, Glove Drawers, Admin Console | Yes | **Yes** (`37/37` live Chrome QA, Light/Dark themes, `Hide text / Pause`, redesigned Admin Console) | **Yes** | Live Chrome QA desktop + mobile (`390x844`, `0px` overflow) + Admin Console verified |
| Security Hardening Pass | Yes | **Yes** (`docs/SECURITY.md`, strict CSP `script-src 'self'`, `10KB`/`2KB` caps, `0` vulns, DOM XSS E2E) | **Yes** | Live CSP, HSTS, `nosniff`, `SAMEORIGIN` headers verified |
| G1 Two-Node Redis Scale | Yes | Typecheck/build only | No | Optional Docker install on `E:\Docker` |
| G2 Innings Summaries | Yes | **Yes** (unit + live innings transition verified) | Unit + local | Deterministic 3-highlight summaries on innings end |
| Bonus: Offline PWA Scorecard | **Yes** | **Yes** (`192`/`512`/`maskable` PNGs, shortcuts, `krikbuzz-shell-v3`, `SKIP_WAITING` banner, offline reload verified) | **Yes** | Live HTTPS SW activated; offline reload rendered cached scorecard + banner |
| Bonus: Voice Ask (`en-IN`, `hi-IN`, `mr-IN`) | **Yes** | **Yes** (editable transcript, language picker, speak toggle, Firefox unsupported notice, `/ask` `200` E2E) | UI + `/ask` | Manual HTTPS mic test recommended on phone/Chrome |
| Bonus: Wicket Web Push | **Yes** | **Yes** (VAPID in gitignored `.env`, `GET /api/push/config`, admin audited `POST /api/push/test`, opaque `PushBell`, confirmed active locally) | Config + UI | Live `enabled: true`, opaque Bell ready; manual device opt-in push pending |

## Remaining Steps Before Submission (Sun 27 Dec, 11:59 PM IST)

- Set up **UptimeRobot** free HTTP monitor (every 5–10 min) on `https://krikbuzz-live-wkq3.onrender.com/api/health` so Render Free stays awake through **31 Jan 2027**.
- Optional cleanup: trim unused `https://krikbuzz-live.onrender.com` from Render `CORS_ORIGINS`; test real device Bell opt-in push & mic dictation.
- Open `https://krikbuzz-live-wkq3.onrender.com` in an incognito window and submit the hackathon portal form manually before **Sun 27 Dec, 11:59 PM IST**.
