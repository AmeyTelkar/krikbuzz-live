# Krikbuzz Live — Architecture

## System Overview

```mermaid
flowchart LR
  Browser["Browser (React 19 + Vite PWA)"] -- "HTTPS /api/*" --> Express["Node.js + Express 5"]
  Browser -- "WSS /ws?matchId=demo&since=N" --> WSHub["Native ws Room Hub"]
  Express --> PG[("PostgreSQL (plain pg)")]
  WSHub --> PG
  Scheduler["MatchScheduler (2.45s)"] -- "FOR UPDATE lock" --> PG
  Scheduler -- "post-commit event" --> WSHub
  Worker["CommentaryWorker (viewer-gated)"] --> PG
  Worker -- "OpenAI-compat JSON" --> LLM["Hosted LLM (Gemini / Groq)"]
  Express -- "Moderation / Ask intent" --> LLM
  WSHub -. "optional G1" .-> Redis[("Redis Pub/Sub & Rate Limit")]
```

## Database Schema & Unique Keys (`db/migrations/001_init.sql`)

| Table | Key / Constraint | Purpose |
| --- | --- | --- |
| `users` | `PRIMARY KEY (id)`, `UNIQUE (email)` | Normalized lowercase email, Argon2id hash, authoritative `role` (`fan` \| `admin`) |
| `matches` | `PRIMARY KEY (id)` | Public match row, `active_cycle_id`, monotonic `last_seq`, `next_due_at`, authoritative `snapshot` JSONB |
| `match_cycles` | `PRIMARY KEY (match_id, cycle_id)` | Permanent compact summary per finished game (preserved after ball pruning) |
| `balls` | `PRIMARY KEY (match_id, seq)` | Immutable delivery facts separated from mutable `commentary` / `commentary_source` |
| `ball_archives` | `PRIMARY KEY (match_id, cycle_id)` | Lossless gzip-compressed JSON archives of finished cycles older than active + 5 hot games |
| `commentary_jobs` | `PRIMARY KEY (match_id, seq)` | Durable per-ball AI queue (newest-first, TTL `expires_at`, incl. zero viewers) |
| `predictions` | `UNIQUE (match_id, cycle_id, innings, over_num, user_id)` | Prevents concurrent duplicate picks per window |
| `chat_messages` | `UNIQUE (match_id, user_id, client_request_id)` | Approved messages only; blocked `422` text is never stored |
| `chat_rate_events` | Index `(user_id, created_at DESC)` | Rolling 5-in-10s limit serialized via `pg_advisory_xact_lock` (or Redis Lua ZSET) |
| `innings_summaries` | `PRIMARY KEY (match_id, cycle_id, innings)` | G2 summary with exactly 3 evidence-backed highlights |
| `outbox_events` | `UNIQUE (dedupe_key)` | Crash recovery between Postgres commit and WebSocket broadcast |
| `llm_usage_daily` | `PRIMARY KEY (usage_date)` | Daily call/token/failure counters enforcing `LLM_DAILY_BUDGET` |
| `admin_audit_logs` | `PRIMARY KEY (id)` | Audit trail for admin simulate actions |
| `push_subscriptions` / `push_deliveries` | `UNIQUE (endpoint)` / `PK (subscription_id, match_id, seq)` | Opt-in Tier 3 Web Push with delivery deduplication |

## Single Delivery Transaction (`server/src/simulator/engine.ts`)

1. `BEGIN`
2. `SELECT * FROM matches WHERE id = $1 FOR UPDATE` — serializes simulator ticks, admin `step`, and prediction submissions on the exact same row lock.
3. If `requireDue: true`, re-check `now >= next_due_at` inside the lock so two G1 instances never emit the same tick.
4. Allocate `nextSeq = last_seq + 1` (never reset across innings, cycles, restarts, or retention pruning).
5. If previous cycle ended, create the next `match_cycles` row seamlessly with zero pause.
6. Run pure `applyDelivery(state, outcome, { seq, ts })`.
7. Insert `balls`, `commentary_jobs`, settle/void `predictions` if an over or innings ended, insert `innings_summaries` (G2) on innings end, update `matches` (`last_seq`, `next_due_at`, `snapshot`), insert `outbox_events`.
8. `COMMIT` — **no LLM, WebSocket, or push network call runs inside the lock.**
9. Immediately fan out the committed ball event via `RealtimeHub.publish`.

## Ordered Replay Sequence Diagram (`server/src/realtime/hub.ts`)

```mermaid
sequenceDiagram
  participant Client as Browser / ws Client
  participant Hub as RealtimeHub
  participant Redis as Redis Pub/Sub (G1)
  participant DB as PostgreSQL

  Client->>Hub: Connect /ws?matchId=demo&since=41
  Hub->>Hub: Register in catching_up mode + buffer=[]
  Hub->>Redis: Confirm subscribe(krikbuzz:match:demo)
  Hub->>DB: SELECT last_seq FROM matches (high-water H = 44)
  Note over Hub: Live seq 45 arrives -> queued in buffer
  Hub->>DB: SELECT * FROM balls WHERE seq > 41 AND seq <= 44 ORDER BY seq ASC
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

## AI Trust Boundaries

- **Per-ball commentary (`server/src/ai/commentary.ts`):** Durable job created for EVERY ball (including zero viewers), processed newest-first with batching, capped exponential backoff, TTL (`expired_template`), and a separate `LLM_COMMENTARY_DAILY_BUDGET` lane so it can never starve moderation/Ask/summaries. Model returns ONLY structured `{ seq, eventType, template }` using approved placeholders (`{batter}`, `{bowler}`, `{runs}`, etc.). Server verifies `eventType` matches the ball, rejects unknown placeholders, rejects raw digits, rejects speculative words (weather/crowd/records), and renders the final string deterministically.
- **Ask the match (`server/src/ai/ask.ts`):** Model acts solely as an intent classifier choosing from 14 allowlisted tools (`get_scoreboard`, `top_scorers`, `top_wicket_takers`, `batter_stats`, `bowler_stats`, `over_summary`, `boundaries_count`, `extras_summary`, `fall_of_wickets`, `last_balls`, `run_rate`, `current_partnership`, `highest_scoring_over`, `refuse`). Numbers are computed strictly in code from the pinned snapshot (`cycleId`, `asOfSeq`). Hard refusals cover future predictions, weather, outside records, and prompt injection.
- **Chat moderation (`server/src/chat/moderation.ts`):** Deterministic severe-abuse precheck (EN/HI/Hinglish) runs first (`422`), followed by strict JSON LLM moderation (`{ allowed, category, reason }`). On LLM outage/timeout: clear abuse -> `422`, ambiguous wording -> retryable `503`, clean cricket banter -> allowed with `moderation_source = 'local-fallback'`.

## Zero-Deletion Storage Projection (21 Dec 2026 – 31 Jan 2027)

- Cadence: `2.5s / ball` → `34,560 balls / day` × `41 days` = **`1,416,960` deliveries**.
- Measured serialized size of one ball JSON frame: **~494 bytes** → ~667 MB raw JSON (and ~850 MB–1.1 GB including Postgres heap & B-tree indexes), which exceeds 50% of typical 500 MB–1 GB managed free tiers.
- Mitigation: **zero deliveries deleted.** `archiveOldCompletedCycles()` gzip-compresses finished cycles older than the active + 5 hot games into `ball_archives`, verifies exact round-trip decompression before compacting hot `balls` rows, and `readReplayBallsPage()` reads transparently across `ball_archives`, in-memory `MatchBallCache`, and hot `balls`. Conservative real-world varied-ball gzip compression (~6–12×) yields ~55–110 MB total across 41 days (synthetic identical-batter smoke check measured 50.7× / 13 MB).

- **Process crash between commit and broadcast:** Outbox sweep republishes any row in `outbox_events` still unpublished after 2 seconds.
- **Downtime restart:** `MatchScheduler.start()` advances stale `next_due_at` forward so the simulator never bursts imaginary downtime balls.
- **Lost Redis pub/sub message (G1):** `RealtimeHub.reconcileRooms()` polls `matches.last_seq` every 5 seconds and replays missed deliveries from Postgres.
- **Client gap:** `liveMatchReducer` applies only `seq === lastAppliedSeq + 1`, buffers later balls, fetches `/api/matches/:id/balls?since=<lastAppliedSeq>`, merges contiguously, and suppresses animation flashes during catch-up.

## Scaling Bottlenecks at 100,000 Concurrent Fans

Using an estimated committed ball frame of ~450 bytes JSON emitted every 2.45s (~0.41 events/sec):
- Raw broadcast egress ≈ `100,000 × 450 B × 0.41 / s` ≈ **18.5 MB/s (~148 Mbps)** before TLS/WS framing overhead (plus chat/leaderboard bursts).
- **First bottleneck on a single Node instance:** Concurrent socket memory + OS file descriptors + network egress/event-loop serialization, followed by **thundering-herd replay reads** against Postgres after a gateway restart.
- **Scaling path:** Split a single hot match across many stateless WS gateway pods subscribed to sharded Redis/NATS channels (sharding by `matchId` alone does not split one viral final), cache the last ~500 serialized balls per match in memory/Redis for fast catch-up with Postgres fallback, serialize JSON once per room/gateway, compute rankings incrementally on over end, and share one AI commentary result per ball across all 100,000 viewers.
- *Note: No 100,000-user load test has been run on this project.*
