# 20-Minute Code Walkthrough Guide

Follow this timed route using exact filenames and functions in this repository.

## Timed Route (20 Minutes)

1. **0–2 min — Product flow (`client/src/App.tsx`, `client/src/pages/LiveMatchPage.tsx`, `client/src/pages/MatchesPage.tsx`)**
   - Root `/` opens straight onto live `demo` without login; `/matches` shows `demo`, 2 simulator-generated completed games, and 2 upcoming fixtures.
   - Desktop renders a 2/3 match column + 1/3 Prediction/Rankings/Chat/Ask rail; mobile uses a safe-area bottom bar.
2. **2–6 min — Cricket reducer & persistence (`shared/src/cricket.ts`, `server/src/simulator/engine.ts`, `db/migrations/001_init.sql`)**
   - `applyDelivery()` is pure and deterministic: wides/no-balls don't advance `legalBalls`, wides don't add batter balls faced, free hits only allow `run_out`, byes/legbyes/run-outs don't charge/credit the bowler, odd physical runs swap strike plus end-of-over swap.
   - `commitNextDelivery()` wraps everything in `SELECT * FROM matches WHERE id = $1 FOR UPDATE` so `seq = last_seq + 1` is strictly monotonic across innings, cycles, restarts, and G1 nodes. Never holds the lock during LLM/WS calls.
3. **6–10 min — Realtime replay & latency (`server/src/realtime/hub.ts`, `client/src/lib/liveReducer.ts`, `client/src/lib/useMatchSocket.ts`)**
   - `handleConnection()` registers the socket in `catching_up` mode with `buffer=[]` **before** reading high-water mark `H` (and confirms Redis subscribe first in G1 mode).
   - `replayRange()` streams `since < seq <= H` in bounded pages with backpressure; `drainBufferAndGoLive()` drains queued balls, fills any gap from Postgres, and flips `mode = 'live'` synchronously with `caught_up`.
   - Client `liveMatchReducer()` applies only `seq === lastAppliedSeq + 1`, buffers gaps, fetches `/api/matches/demo/balls?since=<cursor>`, ignores duplicates, and suppresses score flashes on catch-up.
4. **10–13 min — Predictions & rankings (`shared/src/predictions.ts`, `server/src/app.ts` `/predictions`, `server/src/simulator/engine.ts`)**
   - `computeNextPredictableOver()` uses 1-based over indexing; even a wide before legal ball 1 locks that over immediately.
   - Eligibility check + insert run under the exact same `matches FOR UPDATE` lock as the simulator, plus `UNIQUE (match_id, cycle_id, innings, over_num, user_id)`.
   - `settleOverPredictions()` awards 10 (exact), 3 (adjacent), or 0 inside the ball commit transaction; unstarted overs on shortened innings are voided.
5. **13–16 min — AI guardrails & chat moderation (`server/src/ai/commentary.ts`, `server/src/ai/ask.ts`, `server/src/chat/moderation.ts`, `server/src/chat/service.ts`)**
   - `validateAndRenderTemplate()` enforces exact `eventType`, approved placeholders only, zero raw digits, and server-side rendering.
   - `answerMatchQuestion()` pins `matchId`, `cycleId`, `asOfSeq`, picks one of 14 allowlisted tools, and renders numbers deterministically from stored state.
   - `consumeChatQuota()` enforces 5 msgs in ANY 10s via Postgres `pg_advisory_xact_lock` (or Redis Lua ZSET). `moderateChatMessage()` blocks severe abuse with `422` (never persisted/broadcast).
6. **16–18 min — Measured tests (`tests/unit/`, `tests/integration/api.test.ts`, `scripts/contract.mjs`, `scripts/loadtest.mjs`)**
   - Walk through the 31 passing unit tests and explain why `loadtest.mjs` probes `/api/time` clock offset and checks the persisted range so a ball missed by all 50 clients cannot escape detection.
7. **18–20 min — Scaling & trade-offs (`ARCHITECTURE.md`, `server/src/realtime/redisBus.ts`)**
   - Estimate egress at 100k viewers (`100,000 × 450 B × 0.41 / s ≈ 18.5 MB/s`), explain hot-match horizontal gateway sharding, single-room JSON serialization, bounded recent-ball cache, and 5-game retention pruning without resetting `seq`.

## Three Core Walkthrough Questions (Prepared Answers)

1. **How does a reconnecting fan get every missed ball?**
   Suppose seq 41 was applied, seq 42–44 commit while offline, and seq 45 commits mid-replay. On reconnect (`/ws?matchId=demo&since=41`), `RealtimeHub.handleConnection()` adds the socket in `catching_up` mode with an empty buffer *before* reading `H=44`. Seq 45 queues in `buffer`. `replayRange()` streams 42, 43, 44 from Postgres. `drainBufferAndGoLive()` emits 45, checks `buffer.length === 0`, flips `mode='live'` synchronously, and sends `caught_up`. If a duplicate 44 or early gap arrives, `liveMatchReducer()` ignores `seq <= lastAppliedSeq` and repairs any gap via REST.
2. **How do you stop the AI inventing stats?**
   Commentary is constrained to `{ seq, eventType, template }` with approved placeholders and zero raw digits; `validateAndRenderTemplate()` rejects mismatched outcomes or forbidden words and fills numbers on the server. Ask uses the LLM purely as an intent router over 14 allowlisted tools (`AskToolNameSchema`), executes deterministic code against the pinned `asOfSeq` snapshot, and refuses future/weather/prompt-injection queries. Slow LLM calls run outside the DB lock and never delay ball delivery.
3. **What breaks first at 100,000 fans?**
   On one Node box, socket memory, file descriptors, and outbound bandwidth (~18.5 MB/s / 148 Mbps before TLS overhead at ~450 B/ball every 2.45s) saturate first, followed by Postgres replay storms on restart. Fix by sharding a hot match across many WS gateways via Redis/NATS pub/sub, caching recent balls for catch-up, serializing each event once per gateway, updating leaderboards incrementally on over end, and sharing one AI commentary line per ball across every fan.

## 10 Practice Questions

1. **Why plain `pg` instead of Prisma?** Full visibility into `FOR UPDATE` row locks, `pg_advisory_xact_lock`, and parameterized SQL.
2. **What happens if two G1 instances fire the simulator tick at the same millisecond?** Both lock `matches WHERE id='demo' FOR UPDATE`; the first advances `next_due_at`, the second re-checks `now < dueMs` and exits with zero duplicate ball.
3. **Why does a wide before legal ball 1 lock predictions for over 1?** `computeNextPredictableOver()` checks `currentOverDeliveries === 0` (which counts extras too).
4. **Why isn't `seq` reset when a new game starts?** Reusing `seq` breaks replay cursors (`since=<seq>`) and deduplication across game boundaries.
5. **What protects `demo` even if someone logs in with the seeded admin account?** `app.ts` rejects any `action !== 'step'` on `is_demo` matches with `403 DEMO_PROTECTED`.
6. **Why separate `balls` from `commentary_jobs`?** So a slow or failed LLM never blocks ball commit or WebSocket delivery.
7. **How does the client avoid flashing animations on reconnect?** `APPLY_BALL` accepts `isCatchUp: true` during replay, suppressing `lastEventFlash`.
8. **How is the 5-in-10s chat rate limit atomic across two browser tabs?** Serialized with Redis sorted-set Lua script (when connected) or Postgres `pg_advisory_xact_lock(hashtext('chat-rl:' || userId))`.
9. **What happens when retention prunes old completed games?** Only ball rows older than the active game + 5 completed games are deleted; `match_cycles`, `innings_summaries`, predictions, points, and chat remain, and `seq` stays monotonic.
10. **What prevents a blocked abusive chat message from appearing briefly?** Moderation completes synchronously before `INSERT INTO chat_messages` and before `hub.publish`.

## Milestone Update — Lossless History, SSL, Separate AI Lanes & Motion

- **What changed:** Added `db/migrations/002_archive_and_ai_lanes.sql` (`ball_archives`, `expires_at`, lane budgets), `server/src/db.ts` (`resolvePgSsl`), `server/src/matches/cache.ts` (`MatchBallCache`), `server/src/matches/history.ts` (`readReplayBallsPage`), un-gated newest-first `CommentaryWorker` with TTL & exponential backoff, separate concurrency/budget lanes in `LlmProvider`, Framer Motion micro-animations (`MotionConfig reducedMotion="user"`), and an accessible over-by-over table inside `InsightsPanel`.
- **Plain-language why:** Deliveries are never deleted — old completed games compress cleanly with gzip (round-trip checked before replacing hot rows) so replay works forever from `seq 1` without overflowing free DB limits. Separate AI lanes guarantee that a 24/7 commentary backlog can never starve live chat moderation or Ask.
- **Test evidence (`npm run verify` — Exit 0):** `secret-scan` passed, `typecheck` 0 errors, `lint` 0 errors, **34/34** unit tests passed (`history-and-ssl.test.ts` verified gzip round-trip, hot-cache eviction & commentary patching, and `resolvePgSsl()`), and `build` succeeded cleanly.
- **Still pending live DB:** Supply `DATABASE_URL` for your running PostgreSQL 18.3 (`E:\PostgreSql\bin\psql.exe`, port 5432) so we can execute `db:migrate`, `db:seed`, `test:integration`, `contract`, Playwright screenshots, and the 50-client WS load test.

## Small Code Change to Try Live (with Proof Test)

Change exact prediction points from `10` to `12` in `shared/src/predictions.ts` (`scorePrediction`), update the expected exact score in `tests/unit/predictions.test.ts`, and run `npm test` to prove all 9 bucket boundary cases fail before updating the expectation and pass afterward.
