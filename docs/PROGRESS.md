# Build Progress & Acceptance Matrix

- **Last updated:** 2026-12-21 (local PostgreSQL 18.3 live verification complete!)
- **Tools discovered outside PATH:** **PostgreSQL 18.3** running as Windows service `postgresql-x64-18` (`E:\PostgreSql\bin\psql.exe`, port `5432`). Local `.env` configured (gitignored) against `krikbuzz` and `krikbuzz_test` (`faers_pediatric` untouched). **Docker Desktop**, **Redis/Memurai**, and **Gitleaks** are NOT installed.
- **Missing reference files in workspace:** `docs/PROBLEM_STATEMENT.md` and `docs/design-reference/Krikbuzz-Live-Preview.html` are not yet present in `E:\Live Cricket project\docs\`.

| Milestone / Item | Implemented | Verified Locally | Verified Live | Blockers / Notes |
| --- | --- | --- | --- | --- |
| P0 Scaffold, configs, Docker, CI (`PG_SSL=false`), secret scan | Yes | Yes (`secret-scan`, `db:migrate`, `db:seed`) | No | Install Docker / run Gitleaks in CI |
| M1 Auth & Roles (`server/src/auth/service.ts`) | Yes | **Yes** (`test:integration` + `contract`) | No | Needs deployed URL |
| M2 Cricket Engine, Lossless Archive & Hot Cache | Yes | **Yes** (unit 7/7 + 3/3 + live Postgres `demo` ticking at 2,467 ms max gap) | No | Needs deployed URL |
| M3 Realtime WS Hub (paginated across archive + live) | Yes | **Yes** (WS race test + 50-client 1,650 pairs 0 miss/dup/OOO, p95 15 ms, max 57 ms + 10-client reconnect 700 pairs 0 miss) | No | Needs public WSS 50-client test |
| M4 Predictions & Leaderboard | Yes | **Yes** (unit 17/17 + concurrent `[201, 409]` Postgres test) | No | Needs deployed URL |
| M5 Moderated Fan Chat (422 / local-fallback / 503) | Yes | **Yes** (unit + Postgres `422` & rolling `429` test) | No | Needs `LLM_API_KEY` live smoke test |
| M6 Grounded AI (zero-viewer durable jobs, TTL, reserved lane) | Yes | Partial (unit guards + `contract` Ask pass) | No | Needs `LLM_API_KEY` live smoke test |
| M7 Broadcast UI (dark default, Framer Motion, chart table) | Yes | Build verified | No | Needs Playwright Chromium / Chrome remote debugging for screenshots |
| G1 Two-Node Redis Scale | Yes | Typecheck/build only | No | Needs Docker Desktop |
| G2 Innings Summaries | Yes | Yes (unit test 3 highlights) | No | Needs live innings transition check |
| Bonuses (PWA / Web Push / Voice Ask) | Yes (foundations) | Build verified | No | Verify strictly after Tier 1 & Tier 2 evidence |

## Tier 1 Plain-Language Summary

- `db/migrations/002_archive_and_ai_lanes.sql` adds `ball_archives` (gzip BYTEA), `commentary_jobs.expires_at`, and separate lane budget columns so zero deliveries are ever deleted and commentary can never starve moderation, Ask, or summaries.
- `server/src/matches/history.ts` and `cache.ts` decompress archived cycles transparently during both HTTP (`GET /balls?since=`, max 5,000 with `hasMore`/`nextSince`) and WebSocket multi-page replay.
- `server/src/db.ts` auto-enables TLS/SSL for non-local/managed Postgres hosts (`PG_SSL=auto`).
- `server/src/ai/commentary.ts` processes newest deliveries first including zero-viewer periods, applies capped backoff, and marks stale jobs `expired_template` so template text is never mislabeled as AI.
- Local verification (`npm run verify`) passed 34/34 unit tests, typecheck, lint, secret scan, and production build. Stopped here for review once Tier 1 local checks passed; live DB, Playwright, LLM smoke, and 50-client tests wait for your `DATABASE_URL` and missing files.

## Next Exact Commands (once `.env` has your Postgres 18 `DATABASE_URL`)

```powershell
Copy-Item .env.example .env
# Edit .env with your local PostgreSQL 18.3 password / DATABASE_URL and TEST_DATABASE_URL
npm run db:migrate
npm run db:seed
npm run test:integration
npm run dev
# In a second terminal:
npm run contract -- --url http://localhost:3000
npm run loadtest -- --url http://localhost:3000 --clients 50 --seconds 90
```
