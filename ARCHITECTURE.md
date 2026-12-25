# Krikbuzz Live — Architecture

## System Overview

```mermaid
flowchart LR
  Browser["Browser (React 19 + Vite PWA)"] -- "HTTPS /api/* (10KB cap, strict CSP)" --> Express["Node.js + Express 5"]
  Browser -- "WSS /ws?matchId=demo&since=N (2KB cap)" --> WSHub["Native ws Room Hub"]
  Express --> PG[("PostgreSQL (plain pg, zero ORM)")]
  WSHub --> PG
  WSHub -. "hot active + 5 games" .-> Cache["MatchBallCache (in-memory)"]
  Scheduler["MatchScheduler (~2.45s, zero external cricket API)"] -- "FOR UPDATE lock" --> PG
  Scheduler -- "post-commit event" --> Cache
  Scheduler -- "post-commit event" --> WSHub
  Worker["CommentaryWorker (durable, newest-first, all balls)"] --> PG
  Worker -- "commentary lane (batched, TTL)" --> LLM["Hosted LLM (Groq / Gemini)"]
  Express -- "reserved lane (Moderation / Ask)" --> LLM
  WSHub -. "optional G1 relay" .-> Redis[("Redis Pub/Sub & Lua Rate Limit")]
```

## Database Schema & Migrations

Applied idempotently on startup via `server/src/migrate.ts` (advisory-locked across concurrent nodes) across three SQL files:
- `db/migrations/001_init.sql` — core tables, foreign keys, check constraints, and indexes
- `db/migrations/002_archive_and_ai_lanes.sql` — `ball_archives`, commentary TTL (`expires_at`), and split AI budget lane columns
- `db/migrations/003_security_hardening.sql` — `users.token_version` for immediate JWT revocation on password rotation

| Table | Key / Constraint | Purpose |
| --- | --- | --- |
| `users` | `PRIMARY KEY (id)`, `UNIQUE (email)` | Normalized lowercase email, Argon2id hash, DB-backed `role` (`fan` \| `admin`), `token_version` |
| `matches` | `PRIMARY KEY (id)` | Match row, `active_cycle_id`, monotonic `last_seq`, `next_due_at`, authoritative `snapshot` JSONB |
| `match_cycles` | `PRIMARY KEY (match_id, cycle_id)` | Permanent compact summary per finished game (preserved after ball archiving) |
| `balls` | `PRIMARY KEY (match_id, seq)` | Immutable delivery facts separated from mutable `commentary` / `commentary_source` |
| `ball_archives` | `PRIMARY KEY (match_id, cycle_id)` | Lossless gzip-compressed JSON archives of finished cycles older than active + 5 hot games |
| `commentary_jobs` | `PRIMARY KEY (match_id, seq)` | Durable per-ball AI queue (newest-first, TTL `expires_at`, includes zero-viewer periods) |
| `predictions` | `UNIQUE (match_id, cycle_id, innings, over_num, user_id)` | Prevents concurrent duplicate picks per over window |
| `chat_messages` | `UNIQUE (match_id, user_id, client_request_id)` | Approved messages only; blocked `422` text is never persisted; admin-only `DELETE /api/matches/:id/chat` wipes room & broadcasts `chat_cleared` |
| `chat_rate_events` | Index `(user_id, created_at DESC)` | Rolling 5-in-10s limit serialized via `pg_advisory_xact_lock` (or Redis Lua ZSET) |
| `innings_summaries` | `PRIMARY KEY (match_id, cycle_id, innings)` | G2 summary with 3 evidence-backed highlights |
| `outbox_events` | `UNIQUE (dedupe_key)` | Crash recovery between Postgres commit and WebSocket broadcast |
| `llm_usage_daily` | `PRIMARY KEY (usage_date)` | Persisted daily call/token/failure counters with `commentary_budget_used` and `reserved_budget_used` |
| `admin_audit_logs` | `PRIMARY KEY (id)` | Audit trail for every authorized admin `simulate` action |
| `push_subscriptions` / `push_deliveries` | `UNIQUE (endpoint)` / `PK (subscription_id, match_id, seq)` | Opt-in Tier 3 Web Push with delivery deduplication |

Startup seeding (`server/src/seed.ts`) runs inside per-match `pg_advisory_xact_lock` transactions so concurrent boots (or CI runs) never collide on `matches_pkey`. Integration tests additionally run serialized (`--no-file-parallelism`).

## Ball Counting Model (Zero External Cricket API)

All deliveries come from the built-in simulator (`server/src/simulator/generator.ts`) and pure deterministic reducer (`applyDelivery` in `shared/src/cricket.ts`). Groq is used solely for wording/moderation/intent, never for counting balls or scores.

| Counter | Counts Wides & No-Balls? | Purpose |
| --- | --- | --- |
| `seq` | Yes | Global monotonic replay ID per match (`1, 2, 3...`), never resets across innings or cycles |
| `deliveryInOver` | Yes | Actual physical delivery order in the current over (`1, 2, 3...`, can exceed `6`) |
| `ball` / `ballInOver` | No | Legal balls completed in the current over (`0..6`) |
| `legalBalls` / `overs` | No | Total legal deliveries in innings (`0..120`); formatted as `Math.floor(legalBalls / 6) + "." + (legalBalls % 6)` |

## Single Delivery Transaction (`server/src/simulator/engine.ts`)

1. `BEGIN`
2. `SELECT * FROM matches WHERE id = $1 FOR UPDATE` — serializes simulator ticks, admin `step`, and prediction submissions on the exact same row lock.
3. If `requireDue: true`, re-check `now >= next_due_at` inside the lock so two G1 instances never emit the same tick.
4. Allocate `nextSeq = last_seq + 1` (never reset across innings, cycles, restarts, or archiving).
5. If previous cycle ended, create the next `match_cycles` row seamlessly with zero pause.
6. Run pure `applyDelivery(state, outcome, { seq, ts })`.
7. Insert `balls`, `commentary_jobs`, settle/void `predictions` if an over or innings ended, insert `innings_summaries` (G2) on innings end, update `matches` (`last_seq`, `next_due_at`, `snapshot`), insert `outbox_events`.
8. `COMMIT` — **no LLM, WebSocket, or push network call runs inside the lock.**
9. Immediately append to hot `MatchBallCache` and fan out the committed ball event via `RealtimeHub.publish`.

## Ordered Replay Sequence Diagram (`server/src/realtime/hub.ts`)

```mermaid
sequenceDiagram
  participant Client as Browser / ws Client
  participant Hub as RealtimeHub
  participant Redis as Redis Pub/Sub (G1)
  participant DB as PostgreSQL

  Client->>Hub: Connect /ws?matchId=demo&since=41 (Origin checked when present)
  Hub->>Hub: Attach sync ws.on('message') validator (2KB maxPayload, Zod)
  Hub->>Hub: Register in catching_up mode + buffer=[]
  Hub->>Redis: Confirm subscribe(krikbuzz:match:demo)
  Hub->>DB: SELECT last_seq FROM matches (high-water H = 44)
  Note over Hub: Live seq 45 arrives -> queued in buffer
  Hub->>DB: Read archive + live balls WHERE seq > 41 AND seq <= 44 ORDER BY seq ASC
  Hub-->>Client: ball 42, 43, 44
  Hub->>Hub: Drain buffer (ignore seq <= 44, fill gaps from DB)
  Hub-->>Client: ball 45
  Hub->>Hub: Buffer empty -> flip mode='live' synchronously
  Hub-->>Client: caught_up (lastSeq=45)
```

## Prediction State Transitions

```text
open (0 deliveries incl. extras in over N)
  └─ POST /predictions (under matches FOR UPDATE) ──> pending (locked, unique per user+window)
       ├─ over N finishes normally ──────────────────> settled (10 exact / 3 adjacent / 0)
       ├─ innings ends mid-over N ───────────────────> settled (final runs in partial over N)
       └─ innings ends before over N starts ─────────> void (0 pts, excluded from accuracy)
```

## Frontend Architecture & Single-Mount UI (`client/src/`)

- **Dual themes (`index.css`, `theme.tsx`, `public/theme-init.js`):** Light mode (warm cream/burgundy) and Dark mode (ink navy `#060b16`, cobalt hero, electric lime `#c6ff57`). Pre-paint theme selection lives in external `/theme-init.js` so Helmet keeps `script-src 'self'` with zero `'unsafe-inline'` scripts.
- **Realtime client (`useMatchSocket.ts` + `liveReducer.ts`):** Single native WebSocket per tab guarded by a per-effect `cancelled` flag (prevents React `StrictMode` orphan `since=0` replay storms), passes authoritative `snap.lastSeq` directly into `connect()`, exponential backoff reconnect, gap buffering (fetches `/api/matches/:id/balls?since=<lastAppliedSeq>` on skipped `seq`), in-place commentary patching, instant `currentBowler.name` sync + lightweight `refreshMatchOnly()` on bowler change/wicket/end-of-over/innings flip, and `chat_cleared` handling.
- **Interactive 3D elements (`Graphics.tsx`, `GloveDrawers.tsx`, `MatchHero.tsx`):** Pointer-draggable 3D leather cricket ball (seam roll, flick momentum, damped spring return; hero uses a dedicated flash overlay so 4/6/W never remounts the ball mid-drag) and vertically draggable 3D wicketkeeping glove drawers (`Play` and `Talk`) on **both** desktop and mobile, synced at one `localStorage`-persisted height with `ArrowUp`/`ArrowDown` nudges, scroll auto-fade, wicket catch animation, and haptic vibration where supported.
- **Auth, Profile, Admin Console & Fan Controls:** Dedicated `Fan Login | Admin Login` tabs inside `AuthSheet.tsx` (auto-trims email, hides admin signup, auto-redirects admins straight to `/admin`), opaque clickable `ProfileMenu.tsx` (name, role badge, email, admin-only link, `Sign out`), broadcast-grade `AdminPage.tsx` (hero banner, 4 KPI cards with dual AI lane meters, 3 analytics cards with segmented coverage bar & gzip storage ratio), `CommentaryItem.tsx` (`Hide text` `localStorage` compact mode + `Pause / Resume` feed freeze), and `ChatPanel.tsx` (`Clear my view` + `Show N`, admin-only audited `DELETE /api/matches/:id/chat`). All popovers share opaque `--popover-bg` (`#fffdfb` light / `#0d1833` dark).
- **Single-mount guarantee (`useMediaQuery.ts`, `LiveMatchPage.tsx`):** `PredictionCard`, `RankingsTable`, `ChatPanel`, and `AskPanel` each mount **once** at any viewport width — inside the Glove Drawers on mobile (`<= 767px`), in the right rail on desktop at rest (`>= 1024px`), and temporarily yielded from the rail while a desktop drawer is open so sockets, drafts, quotas, and DOM IDs never duplicate.
- **Accessibility:** Full keyboard navigation, `role="dialog"` / `aria-modal="true"` drawers with focus trap and restore, `prefers-reduced-motion` support, and text/table alternatives for lazy-loaded Recharts insights.
- **Bonus capabilities (PWA, Voice Ask, Wicket Push):**
  - **Offline PWA (`client/public/sw.js`, `manifest.webmanifest`, `scripts/generate-icons.mjs`):** Branded `192x192`, `512x512`, and `512x512 maskable` PNG icons, `/?open=play` and `/?open=talk` shortcuts, `krikbuzz-shell-v3` precaching hashed `/assets/*.js|css|woff2` bundles from `/index.html` (matched by `url.pathname` with `{ ignoreVary: true, ignoreSearch: true }` so `crossorigin` module loads work offline on first visit), manual `SKIP_WAITING` update prompt (`SwUpdateBanner`), and zero caching of `/api/*` or `/ws`. Displays `"Offline · last updated at seq N"` from the public snapshot cache.
  - **Voice Ask (`AskPanel.tsx`):** `en-IN`, `hi-IN`, and `mr-IN` language picker, editable transcript routed through the guarded `/api/matches/:id/ask` pipeline, `speechSynthesis` speak-answer toggle, and explicit unsupported-browser notice.
  - **Wicket Web Push (`PushBell.tsx`, `server/src/realtime/push.ts`):** `GET /api/push/config` returns only `{ enabled, publicKey }`; `POST /api/push/test` is admin-only, strict-validated (`PushTestSchema`), rate-limited (`5/min`), audited (`action = 'push_test'`), and targets only the admin's own devices. Alerts build strictly from ball data (zero AI) and prune `404`/`410` subscriptions.

## AI Trust Boundaries

- **Per-ball commentary (`server/src/ai/commentary.ts`):** Durable job created for **every** ball (including zero viewers), processed newest-first in batches with capped exponential backoff, TTL (`expired_template`), and a separate `LLM_COMMENTARY_DAILY_BUDGET` lane so it can never starve moderation/Ask/summaries. Model receives structured ball facts only (zero user text) and returns ONLY `{ seq, eventType, template }` using approved placeholders (`{batter}`, `{bowler}`, `{runs}`, etc.). Server verifies `eventType`, rejects unknown placeholders/raw digits/speculative words, and renders the final string deterministically.
- **Ask the match (`server/src/ai/ask.ts`):** Input passes `sanitizeUserText` (NFKC + strips zero-width/bidi/control chars). Model acts solely as an intent classifier choosing from 14 allowlisted tools (`get_scoreboard`, `top_scorers`, `top_wicket_takers`, `batter_stats`, `bowler_stats`, `over_summary`, `boundaries_count`, `extras_summary`, `fall_of_wickets`, `last_balls`, `run_rate`, `current_partnership`, `highest_scoring_over`, `refuse`). Numbers are computed strictly in code from the pinned snapshot (`cycleId`, `asOfSeq`).
- **Chat moderation (`server/src/chat/moderation.ts`):** Applies `sanitizeUserText` before deterministic severe-abuse screening (EN/HI/Hinglish → `422`), followed by strict JSON LLM moderation (`{ allowed, category, reason }`) in the reserved lane. On LLM outage/timeout/budget cap: clear abuse → `422`, ambiguous wording → retryable `503`, clean cricket banter → approved with `moderation_source = 'local-fallback'`. Per-user daily caps (`ASK_USER_DAILY_LIMIT`, `MODERATION_USER_DAILY_LIMIT`) complement global Postgres `llm_usage_daily` caps. Setting `LLM_DAILY_BUDGET=0` disables all outbound LLM calls cleanly in test environments. Never store `LLM_API_KEY` or `VAPID_PRIVATE_KEY` in GitHub — configure them strictly in the host's private Environment Variables panel.

## Security Architecture Summary

See [docs/SECURITY.md](docs/SECURITY.md) for the full threat-to-test matrix. Key controls:
- **Auth:** Argon2id password hashing, dummy Argon2id verification on unknown email (prevents timing enumeration), HS256-pinned JWT with DB-backed `role` and `token_version` checked on every request, `IP + email` auth throttling (`30/min`, per-IP ceiling `150/min`), production startup rejects weak `< 32`-byte `JWT_SECRET`.
- **Transport & validation:** Helmet CSP (`script-src 'self'`, same-origin `connect-src`, `nosniff`, `referrer-policy`, no `x-powered-by`), same-origin CORS, `10KB` JSON body limit (`413`), malformed JSON → `400`, strict Zod schemas on REST params/queries/bodies and inbound WS frames (`2KB` `maxPayload`, listener attached synchronously before async DB lookup). `trustProxy`-aware `clientIp` prevents `X-Forwarded-For` spoofing.
- **Logging & supply chain:** Pino redacts secrets/tokens/cookies/passwords/request bodies; React renders every user string as plain text (verified by Playwright DOM XSS test); `zod@4.6.7` and `vitest@5.1.2` upgraded (`0` vulnerabilities in `npm audit --audit-level=high`); CI runs `npm ci`, Gitleaks, `npm audit`, Dependabot, and CodeQL.

## Zero-Deletion Storage Projection (21 Dec 2026 – 31 Jan 2027)

- Cadence: `2.5s / ball` → `34,560 balls / day` × `41 days` = **`1,416,960` deliveries**.
- Measured serialized size of one ball JSON frame: **~494 bytes** → ~667 MB raw JSON (~850 MB–1.1 GB including Postgres heap & B-tree indexes), exceeding 50% of typical 500 MB–1 GB managed free tiers.
- Mitigation: **zero deliveries deleted.** `archiveOldCompletedCycles()` gzip-compresses finished cycles older than the active + 5 hot games into `ball_archives`, verifies exact round-trip decompression before compacting hot `balls` rows, and `readReplayBallsPage()` reads transparently across `ball_archives`, in-memory `MatchBallCache`, and hot `balls`. **Measured real-world result on local Postgres:** **6 finished games (`1,485` balls)** compressed from **`721.4 KB` raw → `60.2 KB` gzipped (`12.0×`, `92% smaller`)**, confirming ~55–110 MB total across 41 days (comfortably under Aiven Free 1 GB and Supabase Free 500 MB limits).

## Free-Tier Deployment Architecture (`render.yaml` + `Dockerfile`)

- **App container:** Multi-stage `node:22-alpine` non-root Docker image serving compiled React SPA (`client/dist`), `/api/*`, and `/ws` from one origin on Render Free Web Service (750 hrs/mo, no credit card; keep awake with a free 10-minute ping to `/api/health`).
- **Database:** External **Aiven Free PostgreSQL** (`1 GB`, no expiry, no credit card; avoid Render Free Postgres which expires in 30 days and Neon Free whose 100 CU-hrs/mo exhausts on 24/7 writes). Set `PG_SSL=auto` and `PG_POOL_MAX=10` (stays safely below Aiven's 20-connection cap).
- **Zero-cost LLM protection:** Groq Free Plan (no card attached) + Postgres `llm_usage_daily` caps (`LLM_DAILY_BUDGET=50`, `LLM_COMMENTARY_DAILY_BUDGET=25`, `LLM_RESERVED_DAILY_BUDGET=25`, or `0` for zero calls). Secrets use `sync: false` in `render.yaml` and live exclusively in the host's private Environment Variables panel.

## Failure Recovery

- **Process crash between commit and broadcast:** Outbox sweep republishes any row in `outbox_events` still unpublished after 2 seconds.
- **Downtime restart:** `MatchScheduler.start()` advances stale `next_due_at` forward so the simulator never bursts imaginary downtime balls.
- **Lost Redis pub/sub message (G1):** `RealtimeHub.reconcileRooms()` polls `matches.last_seq` every 5 seconds and replays missed deliveries from Postgres.
- **Client gap:** `liveMatchReducer` applies only `seq === lastAppliedSeq + 1`, buffers later balls, fetches `/api/matches/:id/balls?since=<lastAppliedSeq>`, merges contiguously, and suppresses animation flashes during catch-up.

## Scaling Bottlenecks at 100,000 Concurrent Fans

Using the measured committed ball frame of ~494 bytes JSON emitted every 2.45s (~0.408 events/sec):
- Raw broadcast egress ≈ `100,000 × 494 B × 0.408 / s` ≈ **20.2 MB/s (~161 Mbps)** before TLS/WS framing overhead (plus chat/leaderboard bursts).
- **First bottleneck on a single Node instance:** Concurrent socket memory + OS file descriptors + network egress/event-loop serialization, followed by **thundering-herd replay reads** against Postgres after a gateway restart.
- **Scaling path:** Split a single hot match across stateless WS gateway pods subscribed to sharded Redis/NATS channels (sharding by `matchId` alone does not split one viral final), cache the last ~500 serialized balls per match in memory/Redis for fast catch-up with Postgres fallback, serialize JSON once per room/gateway, compute rankings incrementally on over end, and share one AI commentary result per ball across all 100,000 viewers.
- *Note: No 100,000-user load test has been run on this project. Local measured benchmark is 50 concurrent WebSocket clients (1,650 pairs, 0 missing/dup/OOO, p95 15 ms, max 57 ms).*
