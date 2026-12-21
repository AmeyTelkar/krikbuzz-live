# Krikbuzz Live

A mobile-first, real-time simulated T20 cricket match centre built for Round 2 of the Full Stack Developer coding challenge. Opens directly on a live simulated match (`demo`: **Solapur Strikers vs Pune Falcons**) with sub-second native WebSocket delivery, strict cursor replay, transactional next-over predictions, moderated fan chat, and grounded match Q&A.

> **Verified status:** Local PostgreSQL 18.3 migrations, seed, `34/34` unit tests, `3/3` Postgres integration tests, contract checks, production builds, and the 50-client WebSocket benchmark (1,650 pairs, 0 missing/dup/out-of-order, p95 15 ms, max 57 ms) all pass. Pending: Playwright screenshots, hosted `LLM_API_KEY` smoke test, G1 Docker Compose Redis test, and public cloud deployment (see [docs/verification.md](docs/verification.md)).

## 🚀 How to Run (Frontend & Backend)

Run all commands from the project root folder: **`E:\Live Cricket project`**

> **First-time setup only** (skip if `.env` and Postgres tables are already created):
> ```powershell
> Copy-Item .env.example .env
> # Put your PostgreSQL DATABASE_URL and TEST_DATABASE_URL inside .env
> npm run db:migrate
> npm run db:seed
> ```

### Option 1 — Run BOTH Backend + Frontend Together (Dev Mode)

```powershell
npm run dev
```

- **Frontend (React + Vite):** http://localhost:5173
- **Backend (Express + WebSocket):** http://localhost:3000
- **Health check:** http://localhost:3000/api/health

### Option 2 — Run Backend and Frontend in Separate Terminals

**Terminal 1 — Backend only (`http://localhost:3000`):**
```powershell
npm --workspace server run dev
```

**Terminal 2 — Frontend only (`http://localhost:5173`):**
```powershell
npm --workspace client run dev
```

### Option 3 — Production Build (Single URL for Everything)

```powershell
npm run build
npm start
```

- **App + API + WebSocket:** http://localhost:3000

### If you see `EADDRINUSE` (Port 3000 already in use)

Another Krikbuzz Live server is already running on port `3000` — just open **http://localhost:3000** directly, or stop it first in PowerShell:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

## Architecture & Stack

- **Monorepo** (`npm` workspaces, TypeScript strict mode, single `package-lock.json`):
  - `shared/`: Zod event schemas, pure deterministic cricket reducer, prediction scoring & window math, team rosters.
  - `server/`: Express 5, native WebSocket (`ws`) attached to the same HTTP server, plain `pg` driver with parameterized SQL and versioned `.sql` migrations (no ORM), Argon2id (`@node-rs/argon2`), HS256 JWT (`jose`), Pino redacted logging, Helmet CSP, optional Redis pub/sub (`ioredis`) and optional Web Push (`web-push`).
  - `client/`: React 19, Vite, React Router, Tailwind CSS v4, CSS custom properties (dark broadcast theme + light theme toggle), TanStack Query, locally bundled `@fontsource/inter` and `@fontsource/space-grotesk`, Lucide icons, lazy-loaded Recharts insights, service worker + offline last-verified scorecard cache.
  - `db/migrations/`: Hand-written SQL schema (`001_init.sql`) with strict row locks and unique constraints.
  - `scripts/`: `contract.mjs`, `loadtest.mjs` (50-client WS latency + optional `--reconnect 10`), `secret-scan.mjs`.

## Exact Contract Endpoints

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `200 {"status":"ok"}` |
| `POST /api/auth/signup` | Public | Creates `fan` account (ignores client-supplied `role`), returns `{token, user}` |
| `POST /api/auth/login` | Public | Verifies Argon2id hash, returns `{token, user}` |
| `GET /api/matches` | Public | Lists live `demo`, 2 simulated completed matches, and 2 upcoming fixtures |
| `GET /api/matches/:id` | Public | Consistent match snapshot with `lastSeq`, `nextPredictableOver`, scorecard, recent balls |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Ascending balls (up to 5,000 per response) with `hasMore` & `nextSince`; reads archive + live rows |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams all pages transparently across compressed archive + live table (one JSON frame per delivery) |
| `POST /api/matches/:id/predictions` | Bearer JWT | Buckets `"0-5"`, `"6-10"`, `"11+"` serialized under the match row lock |
| `GET /api/matches/:id/predictions/me` | Bearer JWT | Current fan's pending, in-progress, settled, and history picks |
| `GET /api/matches/:id/leaderboard` | Public | Cycle-scoped rankings (`points DESC, exactHits DESC, firstPickAt ASC`) |
| `GET /api/matches/:id/chat` | Public | Last 50 approved messages |
| `POST /api/matches/:id/chat` | Bearer JWT | 5 msg / 10s rolling limit + EN/HI/Hinglish moderation (`422` blocked, `429` throttled) |
| `POST /api/matches/:id/ask` | Public (throttled) | Allowlisted 14-tool grounded Q&A pinned to `asOfSeq` |
| `POST /api/matches/:id/simulate` | Admin JWT | On `demo`, **only** `action: "step"` is permitted (never pause/reset/speed) |
| `GET /api/admin/metrics` | Admin JWT | Real DB, socket, commentary job, moderation, and LLM budget diagnostics |

## Quick Start — Windows 11 (PowerShell)

Prerequisites: Node.js 22+ LTS and Docker Desktop (or a local PostgreSQL 16/17 instance).

```powershell
Copy-Item .env.example .env
npm ci
docker compose up -d postgres
npm run db:migrate
npm run db:seed
npm run dev
```

Open `http://localhost:5173` (Vite proxies `/api` and `/ws` to `http://localhost:3000`).

### Ubuntu / Linux

```bash
cp .env.example .env
npm ci
docker compose up -d postgres
npm run db:migrate
npm run db:seed
npm run dev
```

### Two-instance Scaled Mode (G1: Postgres + Redis + app1 + app2 + Nginx)

```powershell
docker compose --profile scale up --build -d
# Open http://localhost:8080
```

## Environment Variables (`.env.example`)

Copy `.env.example` to `.env` (never commit `.env`):
- `DATABASE_URL`, `TEST_DATABASE_URL`, `PG_POOL_MAX`
- `JWT_SECRET` (production requires a unique secret of ≥ 32 chars), `JWT_EXPIRES_IN` (`7d`)
- `SEED_FAN_EMAIL`, `SEED_FAN_PASSWORD`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`
- `SIMULATOR_ENABLED` (`true`), `SIMULATOR_INTERVAL_MS` (`2450`), `ARCHIVE_KEEP_HOT_GAMES` (`5`), `BALLS_PAGE_MAX` (`5000`)
- `PG_SSL` (`auto` | `true` | `false`), `PG_SSL_REJECT_UNAUTHORIZED` (`true`)
- `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_DAILY_BUDGET` (`450`), `LLM_COMMENTARY_DAILY_BUDGET` (`300`), `LLM_RESERVED_DAILY_BUDGET` (`150`), `LLM_TIMEOUT_MS`, `LLM_BATCH_MAX`, `LLM_BATCH_WAIT_MS`, `COMMENTARY_JOB_TTL_MS` (`180000`)
- Optional: `REDIS_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`

## Test Logins (Disposable Local/Seed Accounts)

These accounts are created idempotently by `npm run db:seed` for evaluator testing **only** in this application (change via env vars on deployment and rotate after evaluation):

- **Fan:** `fan@krikbuzz.demo` / `ChangeMeFan!2026` (from `.env.example`)
- **Admin:** `admin@krikbuzz.demo` / `ChangeMeAdmin!2026` (from `.env.example` — on `demo`, only `action: "step"` is permitted)

To register a fresh fan account, use the **Sign in → Create a free fan account** sheet or `POST /api/auth/signup`.

## Verification Commands

```powershell
npm run secret-scan
npm run typecheck
npm run lint
npm test
npm run build
npm run verify
```

With PostgreSQL running and `TEST_DATABASE_URL` set:

```powershell
npm run test:integration
```

Against a running single-node or deployed `BASE_URL`:

```powershell
$base = "https://YOUR-DEPLOYED-HOST"
npm run contract -- --url $base
npm run loadtest -- --url $base --clients 50 --seconds 90
npm run loadtest -- --url $base --clients 50 --seconds 90 --reconnect 10
```

## Feature Status Matrix

| Area | Implemented | Verified Locally | Verified Live | Notes |
| --- | --- | --- | --- | --- |
| M1 Auth & Roles | Yes | Partial (build/types/lint; DB integration needs Postgres) | No | Single 7-day HS256 JWT + Argon2id; README disposable test logins |
| M2 Cricket Engine & Demo | Yes | Yes (unit tests pass) | No | Pure reducer, `FOR UPDATE` row lock, 5-game ball retention |
| M3 Realtime WS & Replay | Yes | Partial (reducer unit tests pass) | No | Needs Postgres + 50-client live run |
| M4 Predictions & Rankings | Yes | Yes (all 9 buckets + window unit tests pass) | No | Needs Postgres concurrency test |
| M5 Moderated Fan Chat | Yes | Partial (precheck unit tests pass) | No | Needs Postgres + live LLM smoke test |
| M6 Grounded AI & Ask | Yes | Partial (guard & Ask unit tests pass) | No | Viewer-gated commentary; 14-tool allowlist |
| M7 Broadcast UI & `/matches` | Yes | Partial (Vite production build passes) | No | Needs Playwright screenshot run |
| G1 Two-Node Redis Scale | Yes | No (code + Compose written) | No | Needs Docker Compose `--profile scale` |
| G2 Innings Summaries | Yes | Yes (unit test: 3 highlights) | No | Persisted on innings end inside tx |
| Bonus: Offline PWA | Yes | Partial (SW + cache + manifest built) | No | Needs browser offline reload check |
| Bonus: Wicket Web Push | Yes | Partial (routes + VAPID notifier built) | No | Needs VAPID keys + browser check |
| Bonus: Voice Ask | Yes | Partial (Web Speech API editable transcript) | No | Browser-dependent (Chromium) |

## Key Design Decisions & Trade-offs

- **Plain `pg` instead of Prisma:** Every transaction lock (`SELECT ... FROM matches WHERE id = $1 FOR UPDATE`) and unique index is directly visible and explainable during the walkthrough.
- **Single 7-day Bearer JWT (localStorage):** Simplifies auth and page-refresh persistence; mitigated with strict Helmet CSP, plain-text React rendering (no `dangerouslySetInnerHTML`), and server-side role lookups. Trade-off documented in `ARCHITECTURE.md`.
- **Durable AI commentary (including zero viewers):** Every committed ball creates a durable `commentary_jobs` row processed newest-first with batching, capped exponential backoff, and a TTL (`COMMENTARY_JOB_TTL_MS`). Stale/budget-capped jobs stay honestly labelled `commentarySource: "template"`. Moderation, Ask, and summaries use a **separate reserved concurrency and daily-budget lane** so commentary backlog can never starve them.
- **Moderation outage fallback:** Clear abuse always returns `422`; clean cricket banter passes with `moderation_source = 'local-fallback'`; borderline words fail safe with retryable `503`.
- **Zero-deletion history & lossless archiving:** Deliveries are **never deleted**. At 2.5s/ball (`34,560 balls/day`), 41 days (21 Dec 2026–31 Jan 2027) is `1,416,960` deliveries (~667 MB raw JSON at 494 B/ball, higher with Postgres heap/indexes). Completed cycles older than the active + 5 hot games are gzip-compressed into `ball_archives` (integrity-checked before compacting hot rows) and transparently decompressed by `GET /api/matches/:id/balls?since=` (up to 5,000/page with `hasMore` & `nextSince`) and WebSocket replay. An in-memory `MatchBallCache` keeps the active + last 5 games hot.
- **Restricted evaluator admin:** Never publish real admin credentials. The README lists only a disposable fan login and a restricted evaluator admin login — on `demo`, the server permits ONLY `action: "step"` (rate-limited and audited). Pause/restart work only on private sandbox matches.

## AI Assistance

See [docs/ai-usage.md](docs/ai-usage.md) for the exact distinction between development-time AI assistance and in-product hosted LLM calls.
