# Krikbuzz Live

A mobile-first, real-time simulated T20 cricket match centre built for Round 2 of the Full Stack Developer coding challenge. Opens directly on a live simulated match (`demo`: Solapur Strikers vs Pune Falcons) with sub-second native WebSocket delivery, strict cursor replay, transactional next-over predictions, moderated fan chat, and grounded match Q&A.

> Verified status: Local PostgreSQL 18.3 migrations, seed, 34/34 unit tests, 3/3 Postgres integration tests, contract checks, production builds, and the 50-client WebSocket benchmark (1,650 pairs, 0 missing, 0 duplicate, 0 out-of-order, p95 15 ms, max 57 ms) all pass. Pending: Playwright screenshots, hosted `LLM_API_KEY` smoke test, G1 Docker Compose Redis test, and public cloud deployment. See [docs/verification.md](docs/verification.md).

## Table of Contents

1. [How to Run (Frontend and Backend)](#how-to-run-frontend-and-backend)
2. [First-Time Setup](#first-time-setup)
3. [Architecture and Stack](#architecture-and-stack)
4. [Exact Contract Endpoints](#exact-contract-endpoints)
5. [Environment Variables](#environment-variables)
6. [Test Logins](#test-logins)
7. [Verification Commands](#verification-commands)
8. [Feature Status Matrix](#feature-status-matrix)
9. [Key Design Decisions and Trade-offs](#key-design-decisions-and-trade-offs)
10. [AI Assistance](#ai-assistance)

## How to Run (Frontend and Backend)

Run all commands from the project root folder: `E:\Live Cricket project`

### Option 1: Both Backend and Frontend Together (Dev Mode)

```powershell
npm run dev
```

| Service | URL |
| --- | --- |
| Frontend (React + Vite) | http://localhost:5173 |
| Backend (Express + WebSocket) | http://localhost:3000 |
| Health check | http://localhost:3000/api/health |

### Option 2: Separate Terminals (Backend and Frontend)

Terminal 1 (Backend only, http://localhost:3000):

```powershell
npm --workspace server run dev
```

Terminal 2 (Frontend only, http://localhost:5173):

```powershell
npm --workspace client run dev
```

### Option 3: Production Build (Single URL)

```powershell
npm run build
npm start
```

Serves frontend, REST API, and WebSocket together at http://localhost:3000.

### Troubleshooting: Port 3000 Already in Use (`EADDRINUSE`)

If port 3000 is already running, open http://localhost:3000 directly or stop the existing process in PowerShell:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

## First-Time Setup

### Windows 11 (PowerShell)

Prerequisites: Node.js 22+ LTS and PostgreSQL 16/17/18 (or Docker Desktop).

```powershell
Copy-Item .env.example .env
# Edit .env with your PostgreSQL DATABASE_URL and TEST_DATABASE_URL
npm ci
docker compose up -d postgres   # skip if using local PostgreSQL
npm run db:migrate
npm run db:seed
npm run dev
```

### Ubuntu / Linux

```bash
cp .env.example .env
# Edit .env with your PostgreSQL DATABASE_URL and TEST_DATABASE_URL
npm ci
docker compose up -d postgres   # skip if using local PostgreSQL
npm run db:migrate
npm run db:seed
npm run dev
```

### Two-Instance Scaled Mode (G1: Postgres + Redis + app1 + app2 + Nginx)

```powershell
docker compose --profile scale up --build -d
# Open http://localhost:8080
```

## Architecture and Stack

Monorepo managed with npm workspaces, TypeScript strict mode, and a single `package-lock.json`.

| Workspace / Folder | Stack and Responsibility |
| --- | --- |
| `shared/` | Zod event schemas, pure deterministic cricket reducer, prediction scoring and window math, team rosters |
| `server/` | Express 5, native WebSocket (`ws`) on the same HTTP server, plain `pg` with parameterized SQL (no ORM), Argon2id (`@node-rs/argon2`), HS256 JWT (`jose`), Pino redacted logs, Helmet CSP, optional Redis (`ioredis`), optional Web Push (`web-push`) |
| `client/` | React 19, Vite, React Router, Tailwind CSS v4, CSS custom properties (dark broadcast theme), Framer Motion, TanStack Query, local `@fontsource/inter` and `@fontsource/space-grotesk`, Lucide icons, lazy-loaded Recharts insights with text table alternative, service worker offline cache |
| `db/migrations/` | Versioned SQL files (`001_init.sql`, `002_archive_and_ai_lanes.sql`) with row locks, unique constraints, and `ball_archives` |
| `scripts/` | `contract.mjs`, `loadtest.mjs` (50-client WS benchmark and reconnect cohort), `secret-scan.mjs` |
| `tests/` | Vitest unit tests, real PostgreSQL integration tests, Playwright E2E specs |

## Exact Contract Endpoints

| Method and Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `200 {"status":"ok"}` |
| `POST /api/auth/signup` | Public | Creates `fan` account (ignores client-supplied `role`), returns `{token, user}` |
| `POST /api/auth/login` | Public | Verifies Argon2id hash, returns `{token, user}` |
| `GET /api/matches` | Public | Lists live `demo`, 2 simulated completed matches, and 2 upcoming fixtures |
| `GET /api/matches/:id` | Public | Consistent match snapshot with `lastSeq`, `nextPredictableOver`, scorecard, and recent balls |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Ascending balls (up to 5,000 per response) with `hasMore` and `nextSince`; reads archive and live rows |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams all pages transparently across compressed archive and live table (one JSON frame per delivery) |
| `POST /api/matches/:id/predictions` | Bearer JWT | Buckets `"0-5"`, `"6-10"`, `"11+"` serialized under the match row lock |
| `GET /api/matches/:id/predictions/me` | Bearer JWT | Current fan pending, in-progress, settled, and history picks |
| `GET /api/matches/:id/leaderboard` | Public | Cycle-scoped rankings (`points DESC, exactHits DESC, firstPickAt ASC`) |
| `GET /api/matches/:id/chat` | Public | Last 50 approved messages |
| `POST /api/matches/:id/chat` | Bearer JWT | 5 msg / 10s rolling limit and EN/HI/Hinglish moderation (`422` blocked, `429` throttled) |
| `POST /api/matches/:id/ask` | Public (throttled) | Allowlisted 14-tool grounded Q&A pinned to `asOfSeq` |
| `POST /api/matches/:id/simulate` | Admin JWT | On `demo`, only `action: "step"` is permitted (never pause, reset, or speed) |
| `GET /api/admin/metrics` | Admin JWT | Real DB, socket, commentary job, archive, moderation, and LLM budget diagnostics |

## Environment Variables

Copy `.env.example` to `.env` (never commit `.env`).

| Group | Variables |
| --- | --- |
| Database | `DATABASE_URL`, `TEST_DATABASE_URL`, `PG_POOL_MAX`, `PG_SSL` (`auto` / `true` / `false`), `PG_SSL_REJECT_UNAUTHORIZED` |
| Auth | `JWT_SECRET` (production requires a unique secret of at least 32 chars), `JWT_EXPIRES_IN` (`7d`) |
| Seed accounts | `SEED_FAN_EMAIL`, `SEED_FAN_PASSWORD`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` |
| Simulator and archives | `SIMULATOR_ENABLED` (`true`), `SIMULATOR_INTERVAL_MS` (`2450`), `ARCHIVE_KEEP_HOT_GAMES` (`5`), `BALLS_PAGE_MAX` (`5000`) |
| Hosted LLM | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_DAILY_BUDGET` (`450`), `LLM_COMMENTARY_DAILY_BUDGET` (`300`), `LLM_RESERVED_DAILY_BUDGET` (`150`), `LLM_TIMEOUT_MS`, `LLM_BATCH_MAX`, `LLM_BATCH_WAIT_MS`, `COMMENTARY_JOB_TTL_MS` (`180000`) |
| Optional | `REDIS_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` |

## Test Logins

These disposable accounts are created idempotently by `npm run db:seed` for evaluator testing only (override via env vars on deployment and rotate after evaluation).

| Role | Email | Password (default in `.env.example`) | Notes |
| --- | --- | --- | --- |
| Fan | `fan@krikbuzz.demo` | `ChangeMeFan!2026` | Predict, chat, and Ask |
| Evaluator Admin | `admin@krikbuzz.demo` | `ChangeMeAdmin!2026` | On `demo`, only `action: "step"` is allowed |

To register a fresh fan account, open Sign in and choose Create a free fan account, or call `POST /api/auth/signup`.

## Verification Commands

### Static Checks, Unit Tests, and Build

```powershell
npm run secret-scan
npm run typecheck
npm run lint
npm test
npm run build
npm run verify
```

### Live PostgreSQL Integration Tests

```powershell
npm run test:integration
```

### Contract and 50-Client WebSocket Load Tests

```powershell
$base = "http://127.0.0.1:3000"   # replace with https://YOUR-DEPLOYED-HOST after deploy
npm run contract -- --url $base
npm run loadtest -- --url $base --clients 50 --seconds 80
npm run loadtest -- --url $base --clients 50 --seconds 35 --reconnect 10
```

## Feature Status Matrix

| Area | Implemented | Verified Locally | Verified Live | Notes |
| --- | --- | --- | --- | --- |
| M1 Auth and Roles | Yes | Yes | No | Integration and contract tests pass on PostgreSQL 18.3 |
| M2 Cricket Engine, Archives, and Demo | Yes | Yes | No | 7/7 unit tests, live `demo` ticking at 2,467 ms max gap |
| M3 Realtime WS and Replay | Yes | Yes | No | 50-client 1,650 pairs (0 missing/dup/OOO, max 57 ms) and 10-client reconnect pass |
| M4 Predictions and Rankings | Yes | Yes | No | 17/17 unit tests and concurrent `[201, 409]` Postgres test pass |
| M5 Moderated Fan Chat | Yes | Yes | No | Unit precheck plus Postgres `422` and rolling `429` pass; LLM smoke pending |
| M6 Grounded AI and Ask | Yes | Partial | No | Guard, Ask, and contract tests pass; live `LLM_API_KEY` smoke pending |
| M7 Broadcast UI and `/matches` | Yes | Build verified | No | Framer Motion and chart table built; Playwright screenshots pending |
| G1 Two-Node Redis Scale | Yes | Typecheck/build only | No | Needs Docker Desktop for `--profile scale` run |
| G2 Innings Summaries | Yes | Yes | No | Unit test verifies 3 evidence-backed highlights |
| Bonus: Offline PWA | Yes | Build verified | No | Verify offline reload after Tier 1 and 2 live checks |
| Bonus: Wicket Web Push | Yes | Build verified | No | Needs VAPID keys and HTTPS browser check |
| Bonus: Voice Ask | Yes | Build verified | No | Feature-detected Web Speech API (Chromium) |

## Key Design Decisions and Trade-offs

- Plain `pg` instead of Prisma: Every transaction lock (`SELECT id FROM matches WHERE id = $1 FOR UPDATE`) and unique constraint is directly visible and explainable in the walkthrough.
- Single 7-day Bearer JWT (`localStorage`): Simplifies auth and refresh persistence; mitigated with strict Helmet CSP, plain-text React rendering (no `dangerouslySetInnerHTML`), and server-side role lookups. Trade-offs are documented in [ARCHITECTURE.md](ARCHITECTURE.md).
- Durable AI commentary (including zero viewers): Every committed ball creates a durable `commentary_jobs` row processed newest-first with batching, capped exponential backoff, and a TTL (`COMMENTARY_JOB_TTL_MS`). Stale or budget-capped jobs stay honestly labelled `commentarySource: "template"`. Moderation, Ask, and summaries use a separate reserved concurrency and daily-budget lane so commentary backlog can never starve them.
- Moderation outage fallback: Clear abuse always returns `422`; clean cricket banter passes with `moderation_source = 'local-fallback'`; borderline words fail safe with retryable `503`.
- Zero-deletion history and lossless archiving: Deliveries are never deleted. At 2.5s per ball (`34,560 balls/day`), 41 days (21 Dec 2026 to 31 Jan 2027) is `1,416,960` deliveries (~667 MB raw JSON at 494 B/ball, higher with Postgres heap and indexes). Completed cycles older than the active plus 5 hot games are gzip-compressed into `ball_archives` (round-trip verified before compacting hot rows) and transparently decompressed by `GET /api/matches/:id/balls?since=` (up to 5,000 per page with `hasMore` and `nextSince`) and WebSocket replay. An in-memory `MatchBallCache` keeps the active plus last 5 games hot.
- Restricted evaluator admin: Never publish real admin credentials. Only a disposable fan login and a restricted evaluator admin login are listed here; on `demo`, the server permits only `action: "step"` (rate-limited and audited). Pause and restart work only on private sandbox matches.

## AI Assistance

See [docs/ai-usage.md](docs/ai-usage.md) for the exact distinction between development-time AI assistance and in-product hosted LLM calls.
