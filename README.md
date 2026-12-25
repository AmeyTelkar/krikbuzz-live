# Krikbuzz Live

A mobile-first, real-time simulated T20 cricket match centre built for Round 2 of the Full Stack Developer coding challenge. Opens directly on a live simulated match (`demo`: Solapur Strikers vs Pune Falcons) with sub-second native WebSocket delivery, strict cursor replay, transactional next-over predictions, moderated fan chat, grounded match Q&A, interactive 3D cricket ball dragging, and draggable 3D wicketkeeping glove drawers on both desktop and mobile.

> Live URL: [https://krikbuzz-live-wkq3.onrender.com](https://krikbuzz-live-wkq3.onrender.com) (Render Free Docker + Aiven Free PostgreSQL, `001`-`003` migrations applied, continuous `demo` simulator active).
>
> Verified status: Live contract checks, live HTTPS PWA offline reload (`krikbuzz-shell-v3`, zero overflow at `390x844`), live Chrome QA (Light/Dark, Glove Drawers, Push Bell, Admin Console, Profile Menu, Groq AI commentary capped cleanly at `25/25` comm / `1/25` rsv), live 10-client reconnect replay (270 pairs, 0 missing/dup/OOO, max 635 ms), and live 50-client WebSocket fan-out (1,800 pairs, 0 missing/dup/OOO, p50 388 ms, p95 571 ms, max 1,057 ms on 0.1 CPU Free Tier) are verified alongside local checks (`43/43` unit, `11/11` Postgres integration, `37/37` Chrome QA, `0` npm audit vulns, `12.0x` gzip archive proof). See [docs/verification.md](docs/verification.md) and [docs/SECURITY.md](docs/SECURITY.md).

> Evaluator Test Logins (disposable seeded accounts only, restricted on public `demo`):
>
> | Role | Email | Password | Permissions on `demo` |
> | --- | --- | --- | --- |
> | Evaluator Admin (`/admin`) | `admin@krikbuzz.demo` | `ChangeMeAdmin!2026` | Step 1 ball (`action: "step"`), test push to own device, delete chat (`pause`/`resume`/`reset` return `403`) |
> | Demo Fan | `fan@krikbuzz.demo` | `ChangeMeFan!2026` | Predict, chat, Ask, Clear own chat view, Hide/Pause commentary |

## Table of Contents

1. [Live Screenshots (Desktop, Mobile, Light and Dark Mode)](#live-screenshots-desktop-mobile-light-and-dark-mode)
2. [How to Run (Frontend and Backend)](#how-to-run-frontend-and-backend)
3. [First-Time Setup](#first-time-setup)
4. [Repository Folder Structure](#repository-folder-structure)
5. [Frontend and Backend Breakdown](#frontend-and-backend-breakdown)
6. [Architecture Diagram](#architecture-diagram)
7. [Core Logic Behind the System](#core-logic-behind-the-system)
8. [Exact Contract Endpoints](#exact-contract-endpoints)
9. [Environment Variables](#environment-variables)
10. [Test Logins](#test-logins)
11. [Verification Commands](#verification-commands)
12. [Feature Status Matrix](#feature-status-matrix)
13. [Key Design Decisions and Trade-offs](#key-design-decisions-and-trade-offs)
14. [Security and AI Assistance](#security-and-ai-assistance)

## Live Screenshots (Desktop, Mobile, Light and Dark Mode)

All screenshots below were captured from the real running production build using Playwright (Google Chrome) against PostgreSQL.

### Desktop (1440x900)

| Light Mode (Hero, Live Feed, Right Rail, Edge Gloves) | Dark Mode (Cobalt Hero, Electric Lime Accent, Edge Gloves) |
| --- | --- |
| ![Desktop Light Mode](docs/screenshots/desktop-1440-unchanged.png) | ![Desktop Dark Mode](docs/screenshots/desktop-1440-dark.png) |

| Desktop Play Glove Drawer Open (Single-Mount, Zero Duplicate IDs) |
| --- |
| ![Desktop Play Drawer Open](docs/screenshots/desktop-1440-play-open.png) |

### Mobile (360x740 and 390x844)

| Mobile Light Mode (360x740) | Mobile Dark Mode (390x844) |
| --- | --- |
| ![Mobile 360x740 Light Mode](docs/screenshots/mobile-360x740-closed-light.png) | ![Mobile 390x844 Dark Mode](docs/screenshots/mobile-390x844-closed-dark.png) |

| Play Drawer (Predict and Rankings) | Talk Drawer (Fan Chat) | Talk Drawer (Ask Match with Voice) |
| --- | --- | --- |
| ![Mobile Play Drawer Open](docs/screenshots/mobile-360x740-play-open.png) | ![Mobile Talk Drawer Chat](docs/screenshots/mobile-360x740-talk-chat.png) | ![Mobile Talk Drawer Ask](docs/screenshots/mobile-390x844-talk-ask.png) |

### Bonus Features (Local Production Build Verified)

| Offline PWA Scorecard (390x844) | Voice Ask (en-IN / hi-IN / mr-IN + Unsupported Notice) | Wicket Push Bell (Hides Admin Test Button from Fans) |
| --- | --- | --- |
| ![Offline PWA Scorecard](docs/screenshots/mobile-390x844-offline-pwa.png) | ![Voice Ask Panel](docs/screenshots/desktop-1440-voice-ask.png) | ![Push Bell Dialog](docs/screenshots/desktop-1440-push-bell.png) |

### Admin Console, Dedicated Admin Login, and Profile Menu

| Admin Console Light Mode | Admin Console Dark Mode |
| --- | --- |
| ![Admin Console Light Mode](docs/screenshots/admin-console-light.png) | ![Admin Console Dark Mode](docs/screenshots/admin-console-dark.png) |

| Dedicated Admin Login Tab | Opaque Profile Menu (Email, Role, Sign Out) |
| --- | --- |
| ![Dedicated Admin Login Tab](docs/screenshots/desktop-1440-admin-login.png) | ![Profile Menu Open](docs/screenshots/desktop-1440-profile-menu.png) |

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

### Zero-Cost Cloud Deployment (Render Free + Aiven Free Postgres)

Use [render.yaml](render.yaml) (Docker Blueprint, no credit card) paired with an external Aiven Free PostgreSQL database (`1 GB`, no expiry). Do not use Render Free PostgreSQL because it expires in 30 days.

1. Create a free Aiven PostgreSQL service (`free-1-1gb`, 1 GB, no expiry) and copy its `DATABASE_URL` URI (remove `?sslmode=require` from the end so `pg` v8.16 honors `PG_SSL_REJECT_UNAUTHORIZED=false`).
2. In Render, deploy this repo using `render.yaml` (`plan: free`, region Singapore, `healthCheckPath: /api/health`).
3. Set all `sync: false` variables privately in Render Environment (never in GitHub): `DATABASE_URL`, `PUBLIC_ORIGIN`, `CORS_ORIGINS`, a fresh 32+ byte `JWT_SECRET`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` (`LLM_DAILY_BUDGET=50`, `LLM_COMMENTARY_DAILY_BUDGET=25`, `LLM_RESERVED_DAILY_BUDGET=25`, or `0` for zero calls), and fresh `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`. Keep `PG_SSL=true`, `PG_SSL_REJECT_UNAUTHORIZED=false`, `PG_POOL_MAX=10`, and `TRUST_PROXY=1`.
4. Point a free uptime monitor (5-10 minute interval) at `https://krikbuzz-live-wkq3.onrender.com/api/health` so Render Free stays awake through 31 January.

## Repository Folder Structure

```text
krikbuzz-live/
├── .github/
│   ├── dependabot.yml                 # Weekly npm and GitHub Actions security updates
│   └── workflows/
│       ├── ci.yml                     # npm ci, Gitleaks, npm audit, typecheck, lint, tests, build
│       └── codeql.yml                 # CodeQL static security analysis (JS/TS)
├── client/                            # React 19 + Vite + Tailwind v4 frontend
│   ├── index.html                     # Loads external /theme-init.js (strict CSP, zero inline JS)
│   ├── public/
│   │   ├── favicon.svg                # Original angled K mark
│   │   ├── icons/                     # Generated 192, 512, and 512 maskable PNG PWA icons
│   │   ├── manifest.webmanifest       # PWA manifest with icons and Predict/Chat shortcuts
│   │   ├── sw.js                      # Service worker (krikbuzz-shell-v3 precache + Web Push, skips /api/)
│   │   └── theme-init.js              # Pre-paint theme loader (avoids refresh flash)
│   └── src/
│       ├── main.tsx                   # App entry, React Query, router, theme, auth providers
│       ├── App.tsx                    # Top bar, routes (/, /matches, /matches/:id, /admin)
│       ├── index.css                  # Light mode (ivory/burgundy) and Dark mode (navy/cobalt/lime) tokens
│       ├── lib/
│       │   ├── api.ts                 # Typed fetch wrapper and WebSocket URL builder
│       │   ├── auth.tsx               # Bearer JWT context and login/signup modal triggers
│       │   ├── theme.tsx              # Persistent Light/Dark theme switcher
│       │   ├── liveReducer.ts         # Gap-buffering, deduping live-event state reducer
│       │   ├── useMatchSocket.ts      # Native WebSocket hook with backoff reconnect and replay
│       │   └── useMediaQuery.ts       # Responsive single-mount breakpoint hook
│       ├── pages/
│       │   ├── LiveMatchPage.tsx      # Root live match view + Glove Drawer orchestration
│       │   ├── MatchesPage.tsx        # Live, Upcoming, and Completed simulated fixtures
│       │   ├── AdminPage.tsx          # Role-gated diagnostics console and demo step control
│       │   └── NotFoundPage.tsx       # 404 fallback page
│       └── components/
│           ├── MatchHero.tsx          # Live scoreboard, chase math, crease stats, 3D ball
│           ├── Graphics.tsx           # BrandMark, ClubCrest, interactive draggable 3D CricketBallArt
│           ├── GloveDrawers.tsx       # Vertically draggable 3D wicketkeeping glove overlay drawers
│           ├── OverStrip.tsx          # Chronological ball chips (dots, 4s, 6s, W, Wd, Nb)
│           ├── BatterRow.tsx          # Striker, non-striker, and bowler figure rows
│           ├── CommentaryItem.tsx     # Grouped feed with Hide text (saved) and Pause/Resume toggles
│           ├── ScorecardPanel.tsx     # Batting, bowling, extras, and fall-of-wickets tables
│           ├── InsightsPanel.tsx      # Lazy-loaded Recharts worm/bar charts + table alternative
│           ├── PredictionCard.tsx     # Next-over bucket picker (0-5, 6-10, 11+) and lock states
│           ├── RankingsTable.tsx      # Cycle-scoped live leaderboard with podium
│           ├── ChatPanel.tsx          # Moderated chat, Clear my view + admin Delete for all
│           ├── AskPanel.tsx           # Grounded Q&A, en-IN/hi-IN/mr-IN Voice Ask, speech toggle
│           ├── PushBell.tsx           # Opaque Wicket Alerts dialog + admin-only test push button
│           ├── ProfileMenu.tsx        # Opaque avatar menu showing email, role, Admin link, Sign out
│           ├── SwUpdateBanner.tsx     # Manual reload prompt on service worker updates
│           ├── InningsSummaryBanner.tsx # G2 three-highlight innings summary card
│           ├── ConnectionBanner.tsx   # Live, catching-up, reconnecting, and offline seq banners
│           ├── AuthSheet.tsx          # Fan Login and dedicated Admin Login tabs with auto-redirect
│           └── ErrorBoundary.tsx      # React error boundary fallback
├── server/                            # Express 5 + native ws + plain pg backend
│   └── src/
│       ├── index.ts                   # Server bootstrap, cache warm, scheduler, graceful shutdown
│       ├── app.ts                     # Helmet CSP, CORS, Zod validation, REST routes, SPA static serve
│       ├── config.ts                  # Zod env validation, production JWT entropy guard
│       ├── db.ts                      # Single pg Pool (PG_SSL auto/true/false) + transaction helper
│       ├── migrate.ts                 # Advisory-locked SQL migration runner
│       ├── seed.ts                    # Advisory-locked idempotent seed (demo, 2 completed, 2 upcoming)
│       ├── errors.ts                  # Unified JSON error mapping (400/401/403/404/409/413/422/429/503)
│       ├── logger.ts                  # Pino structured logger with secret/body redaction
│       ├── auth/service.ts            # Argon2id, HS256 JWT + token_version, dummy hash, IP+email limits
│       ├── simulator/
│       │   ├── generator.ts           # Weighted deterministic T20 delivery outcome generator
│       │   ├── engine.ts              # Row-locked ball commit, prediction settlement, cycle rotation
│       │   └── scheduler.ts           # Self-running background tick loop for match "demo"
│       ├── matches/
│       │   ├── snapshot.ts            # Builds consistent MatchSnapshotResponse from DB rows
│       │   ├── history.ts             # Lossless gzip archive reader/compressor + paginated replay
│       │   └── cache.ts               # Hot in-memory ball cache (active + last 5 completed games)
│       ├── predictions/queries.ts     # Leaderboard and personal prediction queries
│       ├── chat/
│       │   ├── moderation.ts          # NFKC/zero-width sanitizer, local screen, hybrid LLM verdict
│       │   └── service.ts             # Atomic 5 msg/10s quota (Redis Lua or Postgres advisory lock)
│       ├── ai/
│       │   ├── provider.ts            # Single OpenAI-compatible HTTP adapter with lane semaphores
│       │   ├── commentary.ts          # Durable newest-first batched commentary worker + placeholder guard
│       │   └── ask.ts                 # 14-tool allowlisted grounded Q&A engine
│       ├── realtime/
│       │   ├── hub.ts                 # Gap-free WS replay hub (2KB maxPayload, origin check, trustProxy)
│       │   ├── redisBus.ts            # Optional Redis pub/sub adapter + Lua rolling rate limit
│       │   └── push.ts                # Optional VAPID Web Push wicket notifier
│       └── cli/                       # Standalone migrate and seed scripts
├── shared/                            # Shared TypeScript package (@krikbuzz/shared)
│   └── src/
│       ├── schemas.ts                 # Strict Zod schemas, sanitizeUserText, WS/REST types
│       ├── cricket.ts                 # Pure applyDelivery reducer, overs/CRR/RRR, summaries
│       ├── predictions.ts             # Over locking rules and 10/3 point scoring
│       ├── teams.ts                   # Six fictional Maharashtra T20 team rosters
│       └── index.ts                   # Public workspace exports
├── db/
│   ├── docker-init/                   # Creates krikbuzz_test DB in Docker Postgres
│   └── migrations/
│       ├── 001_init.sql               # Core tables, constraints, indexes
│       ├── 002_archive_and_ai_lanes.sql # ball_archives + commentary TTL + daily budget lanes
│       └── 003_security_hardening.sql # users.token_version for immediate session revocation
├── nginx/nginx.conf                   # Reverse proxy config for G1 two-instance mode
├── scripts/
│   ├── contract.mjs                   # Verifies all required evaluator REST routes and envelopes
│   ├── generate-icons.mjs             # Generates 192, 512, and 512 maskable PNG PWA icons
│   ├── loadtest.mjs                   # Real 50-client WebSocket fan-out and reconnect benchmark
│   └── secret-scan.mjs                # Built-in pre-commit/CI secret pattern scanner
├── tests/
│   ├── unit/                          # 43 unit tests (cricket, predictions, AI, reducer, SSL, security, bonus)
│   ├── integration/                   # 11 real PostgreSQL tests (auth, locks, replay, archives, security, push, chat wipe)
│   └── e2e/                           # Playwright specs (Glove Drawers, desktop/mobile, DOM XSS, bonus features)
├── docs/
│   ├── screenshots/                   # Real Playwright screenshots referenced by this README
│   ├── SECURITY.md                    # Threat, mitigation, file/function, and test verification table
│   ├── verification.md                # Measured test logs and load-test evidence
│   ├── ai-usage.md                    # Dev-time vs runtime AI usage notes
│   ├── walkthrough.md                 # Plain-language interview walkthrough guide
│   └── PROGRESS.md                    # Milestone progress log
├── ARCHITECTURE.md                    # Deep-dive system diagram, data model, and scale trade-offs
├── Dockerfile                         # Multi-stage production container image
├── render.yaml                        # Render Free Web Service Blueprint (pair with Aiven Postgres)
├── docker-compose.yml                 # Default Postgres + optional G1 scale profile
└── package.json                       # npm workspaces root scripts and lockfile
```

## Frontend and Backend Breakdown

### Frontend (`client/`)

| Layer | Technology / File | What It Does |
| --- | --- | --- |
| UI Framework | React 19 + TypeScript + Vite | Fast SPA served from the same origin as the API and WebSocket |
| Styling and Themes | Tailwind CSS v4 + CSS custom properties (`index.css`) | Light mode (warm cream/burgundy) and Dark mode (ink navy/cobalt/electric lime), locally bundled Inter and Space Grotesk fonts |
| Motion and 3D | Framer Motion + CSS 3D / SVG (`Graphics.tsx`, `GloveDrawers.tsx`) | Pointer-draggable 3D leather cricket ball with spring return; vertically draggable 3D wicketkeeping glove drawers synced across both edges |
| Realtime State | `useMatchSocket.ts` + `liveReducer.ts` | Single native WebSocket per tab, exponential backoff reconnect, gap buffering, commentary patch updates without remounting rows |
| Data Fetching | TanStack Query + `api.ts` | Cached REST queries for matches, leaderboard, predictions, and admin diagnostics |
| Charts | Lazy-loaded Recharts (`InsightsPanel.tsx`) | Worm chart, runs-per-over bars, partnerships, and accessible text/table alternatives |
| Offline and PWA | `manifest.webmanifest` + `sw.js` | Caches static public app shell only (never authenticated API responses or tokens) |

### Backend (`server/` and `shared/`)

| Layer | Technology / File | What It Does |
| --- | --- | --- |
| HTTP and Security | Express 5 + Helmet + CORS + Zod | Strict CSP (`script-src 'self'`), same-origin CORS, 10KB JSON limit (`413`), strict Zod validation on params/queries/bodies |
| Database | Plain `pg` + versioned `.sql` migrations (no ORM) | Parameterized SQL everywhere, row-locked transactions (`FOR UPDATE`), advisory locks for idempotent seed/migrations and chat rate limits |
| Auth | `@node-rs/argon2` + `jose` HS256 JWT | DB-backed role and `token_version` lookup on every request, dummy Argon2id hash on unknown emails, IP+email login throttling |
| Realtime Hub | Native `ws` (`realtime/hub.ts`) | 2KB inbound cap, Zod validation on client frames, Origin check when present, gap-free replay + live fan-out serialized once per room |
| Simulator and AI | `simulator/`, `ai/`, `chat/` | Built-in T20 ball simulator (no third-party cricket API), template-first commit, durable batched commentary worker, reserved interactive LLM lane |
| Optional Scale and Push | `redisBus.ts` + `push.ts` | G1 Redis pub/sub relay + Lua rolling rate limiter; optional VAPID Web Push wicket alerts |

## Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["Browser (React 19 + Vite + Tailwind)"]
    UI["MatchHero, Feed, Scorecard, Insights"]
    GD["3D Glove Drawers (Play / Talk)"]
    WSClient["useMatchSocket + liveReducer"]
  end

  subgraph Server["Node.js / Express 5 (Single Origin)"]
    API["REST API + Helmet CSP + Zod"]
    Hub["Native WebSocket Hub (/ws)"]
    Sim["Simulator Scheduler (match: demo)"]
    AI["AI Lanes: Commentary Batch | Reserved (Mod/Ask)"]
  end

  subgraph Data["Persistence and Optional Scale"]
    PG["PostgreSQL (matches, balls, ball_archives, predictions, chat, users)"]
    Cache["Hot MatchBallCache (active + 5 games)"]
    Redis["Optional Redis Pub/Sub (G1 2-instance mode)"]
    LLM["Hosted OpenAI-Compatible LLM (Groq / Gemini)"]
  end

  UI --> API
  GD --> API
  WSClient <-->|"JSON frames (seq replay + live)"| Hub
  Sim -->|"FOR UPDATE tx"| PG
  Sim --> Cache
  Sim --> Hub
  API <--> PG
  Hub -->|"replay pages"| PG
  Hub --> Cache
  Hub <-->|"G1 relay"| Redis
  AI -->|"newest-first, TTL, daily cap"| PG
  AI --> LLM
  AI -->|"patch event"| Hub
```

## Core Logic Behind the System

### 1. Ball Counting and Simulator (Zero External Cricket API)

We do not call any third-party cricket score API. Our own simulator commits one delivery roughly every `2.45s` (`SIMULATOR_INTERVAL_MS`) inside a single locked PostgreSQL transaction (`SELECT ... FROM matches WHERE id = $1 FOR UPDATE` in `server/src/simulator/engine.ts`). Four separate counters keep replay and cricket rules exact:

| Field | Meaning | Counts Wides and No-Balls? |
| --- | --- | --- |
| `seq` | Global monotonic delivery cursor per match (`1, 2, 3...`), never resets across new games | Yes |
| `deliveryInOver` | Physical delivery order within the current over (`1, 2, 3...`, can exceed `6`) | Yes |
| `ball` / `ballInOver` | Legal balls completed in the current over (`0` to `6`) | No |
| `legalBalls` / `overs` | Total legal balls in innings (max `120` in T20); formatted as `Math.floor(legalBalls / 6) + "." + (legalBalls % 6)` | No |

Wides do not increment batter balls faced; no-balls set `freeHit = true` for the next legal ball (where only `run_out` is allowed); bowlers are never credited with `run_out`, `byes`, or `legbyes`. All rules live in the pure shared reducer `applyDelivery` in `shared/src/cricket.ts`.

### 2. Gap-Free WebSocket Replay (Zero Missed or Duplicate Balls)

When a client connects to `WS /ws?matchId=demo&since=<seq>`, `server/src/realtime/hub.ts` executes five strict steps:

1. Attach inbound message validation immediately before any `await` (2KB `maxPayload`, Zod `WsClientMessageSchema`).
2. Register the socket in `catching_up` mode with an in-memory buffer BEFORE reading high-water mark `H` from PostgreSQL (in Redis G1 mode, confirm pub/sub subscription before reading `H`).
3. Stream persisted balls where `since < seq <= H` in ascending pages across both compressed `ball_archives` and live `balls`.
4. Drain buffered live events in order, fetching any missing seq gap from PostgreSQL before sending.
5. Flip `mode = 'live'` synchronously inside the empty-buffer check and emit `caught_up`.

### 3. Transactional Prediction Locking and Scoring

`POST /api/matches/:id/predictions` takes the exact same `FOR UPDATE` row lock on `matches` as the ball simulator (`server/src/app.ts` and `server/src/simulator/engine.ts`). Eligibility is checked against `computeNextPredictableOver(snapshot)` inside that lock, paired with a unique constraint on `(match_id, cycle_id, innings, over_num, user_id)`. Concurrent duplicate requests always resolve cleanly to one `201` and one `409`. Exact bucket hits score `10` points, adjacent buckets score `3`, and unstarted overs when an innings ends early are marked `void`.

### 4. Fan Chat Rate Limit and Hybrid Moderation

- Rolling limit of `5` messages in ANY `10s` window per fan across tabs/instances (Redis Lua sorted-set script in G1 mode, or Postgres `pg_advisory_xact_lock` otherwise).
- `sanitizeUserText` applies NFKC normalization and strips zero-width, bidi override, and control characters before screening.
- Severe abuse blocks immediately with `422`. Healthy LLM checks run in the reserved lane recognizing English, Hindi, and Hinglish banter. If the LLM is unavailable or budget-capped: severe abuse returns `422`, borderline wording returns retryable `503`, and clean banter is approved honestly with `moderation_source = 'local-fallback'`.

### 5. Grounded AI Commentary and Ask the Match

- Every committed delivery writes its deterministic `template` line and broadcasts immediately (never blocking the scoreboard on AI).
- Every delivery also inserts a durable `commentary_jobs` row (even with zero viewers), processed newest-first in batches with capped exponential backoff and a TTL (`COMMENTARY_JOB_TTL_MS`). Stale or budget-capped jobs honestly stay labelled `"template"`.
- Placeholder validation guards every LLM commentary line: the model only outputs approved placeholders (`{batter}`, `{score}`, etc.) with zero raw digits allowed, so it cannot hallucinate numbers.
- Separate concurrency semaphores and daily budget columns (`LLM_COMMENTARY_DAILY_BUDGET` vs `LLM_RESERVED_DAILY_BUDGET` in PostgreSQL `llm_usage_daily`) ensure a commentary backlog can never starve Chat Moderation or Ask.
- Ask uses 14 allowlisted server tools over stored match state (`server/src/ai/ask.ts`), pinned to `asOfSeq`, refusing predictions, weather, outside records, and prompt injection.

### 6. Lossless History and Archive Storage

Deliveries are never deleted. At 2.5s per ball (`34,560 balls/day`), 41 days (21 Dec 2026 to 31 Jan 2027) is `1,416,960` deliveries (~667 MB raw JSON at 494 B/ball, higher with Postgres heap and indexes). Completed cycles older than the active game plus `5` hot games are gzip-compressed into `ball_archives` (round-trip verified before compacting hot rows) and transparently read back by both `GET /api/matches/:id/balls?since=` (up to 5,000 per page with `hasMore` and `nextSince`) and WebSocket replay.

### 7. Interactive UI Details

- The 3D leather cricket ball supports pointer/touch dragging, tilt, seam rolling tied to drag distance, flick momentum, and damped spring return (`client/src/components/Graphics.tsx`).
- The two 3D wicketkeeping glove drawers (`Play` and `Talk`) render on both desktop and mobile, drag vertically in sync (saved to `localStorage`), respect `ArrowUp`/`ArrowDown`, fade during scroll, play a catch animation on tap or live wickets, and reuse the existing Prediction, Rankings, Chat, and Ask components as single mounts (zero duplicate sockets or IDs).

## Exact Contract Endpoints

| Method and Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `200 {"status":"ok"}` |
| `POST /api/auth/signup` | Public | Creates `fan` account (strips client-supplied `role`), returns `{token, user}` |
| `POST /api/auth/login` | Public | Verifies Argon2id hash (dummy hash on unknown email), returns `{token, user}` |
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

Copy `.env.example` to `.env` (never commit `.env`). Never put `LLM_API_KEY` or `VAPID_PRIVATE_KEY` in GitHub; paste them only into your host's private Environment Variables panel. If you ever want zero external AI calls in a test environment, set `LLM_DAILY_BUDGET=0`.

| Group | Variables |
| --- | --- |
| Database | `DATABASE_URL`, `TEST_DATABASE_URL`, `PG_POOL_MAX`, `PG_SSL` (`auto` / `true` / `false`), `PG_SSL_REJECT_UNAUTHORIZED` |
| Auth | `JWT_SECRET` (production requires a random secret of at least 32 bytes), `JWT_EXPIRES_IN` (`7d`) |
| Seed accounts | `SEED_FAN_EMAIL`, `SEED_FAN_PASSWORD`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` |
| Simulator and archives | `SIMULATOR_ENABLED` (`true`), `SIMULATOR_INTERVAL_MS` (`2450`), `ARCHIVE_KEEP_HOT_GAMES` (`5`), `BALLS_PAGE_MAX` (`5000`) |
| Hosted LLM | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_DAILY_BUDGET`, `LLM_COMMENTARY_DAILY_BUDGET`, `LLM_RESERVED_DAILY_BUDGET`, `ASK_USER_DAILY_LIMIT`, `MODERATION_USER_DAILY_LIMIT`, `LLM_TIMEOUT_MS`, `LLM_BATCH_MAX`, `LLM_BATCH_WAIT_MS`, `COMMENTARY_JOB_TTL_MS` |
| Optional | `REDIS_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `TRUST_PROXY` |

## Test Logins

These disposable accounts are created idempotently by `npm run db:seed` for evaluator testing only (override via env vars on deployment and rotate after evaluation).

| Role | Email | Password (default in `.env.example`) | Notes |
| --- | --- | --- | --- |
| Evaluator Admin (`/admin`) | `admin@krikbuzz.demo` | `ChangeMeAdmin!2026` | On `demo`, only `action: "step"`, admin test push (own device), and audited chat delete are allowed; `pause`/`resume`/`reset` return `403` |
| Fan | `fan@krikbuzz.demo` | `ChangeMeFan!2026` | Predict, chat, Ask, Clear own chat view, Hide/Pause commentary |

Override `SEED_ADMIN_PASSWORD` and `SEED_FAN_PASSWORD` in your host Environment Variables panel if you want different passwords on a live deployment, and keep any personal admin login private (never commit `.env`).

To register a fresh fan account, open Sign in and choose Create a free fan account, or call `POST /api/auth/signup`.

## Verification Commands

### Static Checks, Unit Tests, Audit, and Build

```powershell
npm run secret-scan
npm audit --audit-level=high
npm run typecheck
npm run lint
npm test
npm run build
npm run verify
```

### Live PostgreSQL Integration Tests (Serialized)

```powershell
npm run test:integration
```

### Contract, Playwright E2E, and 50-Client WebSocket Load Tests

```powershell
$base = "https://krikbuzz-live-wkq3.onrender.com"   # or http://127.0.0.1:3000 for local
npm run contract -- --url $base
npm run loadtest -- --url $base --clients 50 --seconds 80
npm run loadtest -- --url $base --clients 50 --seconds 35 --reconnect 10
$env:PW_CHANNEL = "chrome"; $env:BASE_URL = $base; npx playwright test tests/e2e/glove-drawers.spec.ts tests/e2e/security-xss.spec.ts tests/e2e/bonus-features.spec.ts --project=desktop-1440 --workers=1
```

## Feature Status Matrix

| Area | Implemented | Verified Locally | Verified Live | Notes |
| --- | --- | --- | --- | --- |
| M1 Auth, Roles, and `token_version` | Yes | Yes | Yes | Live contract `401`/`403` + signup role escalation ignored + `Admin Login` -> `/admin` + `ProfileMenu` sign out |
| M2 Cricket Engine, Archives, and Demo | Yes | Yes | Yes | Live `demo` advancing on Aiven Postgres; local 6 games / 1,485 balls gzip-archived (`12.0x`) |
| M3 Realtime WS and Replay | Yes | Yes | Yes | Live 50-client 1,800 pairs (0 missing/dup/OOO, p50 388 ms, p95 571 ms, max 1,057 ms on 0.1 CPU); 10-client reconnect 270 pairs (0 miss, max 635 ms) |
| M4 Predictions and Rankings | Yes | Yes | Yes | Live contract prediction submit + `409` duplicate; local concurrent `[201, 409]` + locked-over `409` pass |
| M5 Moderated Fan Chat and Clear Chat | Yes | Yes | Yes | Live contract `201` approved + `422` abusive block; local `429`, `Clear my view`, admin `DELETE /chat` |
| M6 Grounded AI and Ask | Yes | Yes | Yes | Live Groq (`openai/gpt-oss-20b`) `26` `ai_complete` balls (`25/25` comm, `1/25` rsv); live Ask `200` |
| M7 Broadcast UI, Ball Physics, Glove Drawers | Yes | Yes | Yes | Live Chrome QA desktop + mobile (`390x844`, `0px` overflow), Light/Dark, Glove Drawers, redesigned Admin Console |
| Security Hardening Pass | Yes | Yes | Yes | Live CSP (`script-src 'self'`), HSTS, `nosniff`, `SAMEORIGIN`; local `0` npm audit vulns & DOM XSS E2E pass |
| G1 Two-Node Redis Scale | Yes | Typecheck/build only | No | Needs Docker Desktop for `--profile scale` run |
| G2 Innings Summaries | Yes | Yes | Yes (unit + local) | Verified in unit tests & local innings transitions |
| Bonus: Offline PWA | Yes | Yes | Yes | Live HTTPS SW activated (`krikbuzz-shell-v3`); offline reload rendered cached scorecard + banner |
| Bonus: Wicket Web Push | Yes | Yes | Partial | Live `GET /api/push/config` `enabled: true`, opaque Bell ready; real device opt-in push delivery not yet clicked |
| Bonus: Voice Ask | Yes | Yes | Partial | Live UI & `/ask` verified; real HTTPS microphone dictation pending manual device test |

## Key Design Decisions and Trade-offs

- Plain `pg` instead of Prisma: Every transaction lock (`FOR UPDATE`), advisory lock (`pg_advisory_xact_lock`), and unique constraint is directly visible and easy to explain during the walkthrough.
- Single 7-day Bearer JWT (`localStorage`): Simplifies auth persistence; mitigated with `token_version` revocation, DB-backed roles, strict Helmet CSP (`script-src 'self'`), and plain-text React rendering. Trade-offs are documented in [ARCHITECTURE.md](ARCHITECTURE.md).
- Restricted evaluator admin: Real admin setup stays local; on `demo`, the evaluator admin can run only `action: "step"` (rate-limited and audited).
- Single-mount UI components across Glove Drawers: Prediction, Rankings, Chat, and Ask mount once at any viewport width so WebSocket listeners, drafts, quotas, and DOM IDs never duplicate.

## Security and AI Assistance

- Security threat table, mitigations, and test mapping: [docs/SECURITY.md](docs/SECURITY.md)
- Development-time vs runtime hosted LLM usage notes: [docs/ai-usage.md](docs/ai-usage.md)
- Deep-dive architecture and scale bottlenecks at 100,000 fans: [ARCHITECTURE.md](ARCHITECTURE.md)
