# 20-Minute Code Walkthrough Guide

Follow this timed route using exact filenames and functions in this repository.

## Timed Route (20 Minutes)

1. **0–2 min — Product flow (`client/src/App.tsx`, `client/src/pages/LiveMatchPage.tsx`, `client/src/pages/MatchesPage.tsx`)**
   - Root `/` opens straight onto live `demo` without login; `/matches` shows `demo`, 2 simulator-generated completed games, and 2 upcoming fixtures.
   - Desktop renders a 2/3 match column + 1/3 Prediction/Rankings/Chat/Ask rail; mobile (`<= 767px`) puts Play (Predict + Rankings) and Talk (Chat + Voice Ask) inside single-mount draggable 3D wicketkeeping Glove Drawers, keeping the scoreboard uncluttered.
2. **2–6 min — Cricket reducer & persistence (`shared/src/cricket.ts`, `server/src/simulator/engine.ts`, `db/migrations/001_init.sql`–`003_security_hardening.sql`)**
   - `applyDelivery()` is pure and deterministic: wides/no-balls don't advance `legalBalls`, wides don't add batter balls faced, free hits only allow `run_out`, byes/legbyes/run-outs don't charge/credit the bowler, odd physical runs swap strike plus end-of-over swap.
   - `commitNextDelivery()` wraps everything in `SELECT * FROM matches WHERE id = $1 FOR UPDATE` so `seq = last_seq + 1` is strictly monotonic across innings, cycles, restarts, archiving, and G1 nodes. Never holds the lock during LLM/WS/push calls.
3. **6–10 min — Realtime replay & latency (`server/src/realtime/hub.ts`, `client/src/lib/liveReducer.ts`, `client/src/lib/useMatchSocket.ts`)**
   - `handleConnection()` attaches the synchronous Zod `ws.on('message')` validator (`maxPayload: 2048`), registers the socket in `catching_up` mode with `buffer=[]` **before** reading high-water mark `H` (and confirms Redis subscribe first in G1 mode).
   - `replayRange()` streams `since < seq <= H` in bounded pages with backpressure across `ball_archives` + hot `balls`; `drainBufferAndGoLive()` drains queued balls, fills any gap from Postgres, and flips `mode = 'live'` synchronously with `caught_up`.
   - Client `liveMatchReducer()` applies only `seq === lastAppliedSeq + 1`, buffers gaps, fetches `/api/matches/demo/balls?since=<cursor>`, clears stale crease batters/bowler on innings transitions (while `useMatchSocket.ts` triggers `refreshSnapshot()`), ignores duplicates, and suppresses flashes during catch-up.
4. **10–13 min — Predictions & rankings (`shared/src/predictions.ts`, `server/src/app.ts` `/predictions`, `server/src/simulator/engine.ts`)**
   - `computeNextPredictableOver()` uses 1-based over indexing; even a wide before legal ball 1 locks that over immediately.
   - Eligibility check + insert run under the exact same `matches FOR UPDATE` lock as the simulator, plus `UNIQUE (match_id, cycle_id, innings, over_num, user_id)`.
   - `settleOverPredictions()` awards 10 (exact), 3 (adjacent), or 0 inside the ball commit transaction; unstarted overs on shortened innings are voided.
5. **13–16 min — AI guardrails, security & chat moderation (`server/src/ai/commentary.ts`, `server/src/ai/ask.ts`, `server/src/chat/moderation.ts`, `docs/SECURITY.md`)**
   - Durable `commentary_jobs` are created for every ball (including zero viewers), processed newest-first in batches with TTL (`expired_template`) and a separate `LLM_COMMENTARY_DAILY_BUDGET` lane so commentary never starves moderation, Ask, or summaries. Set `LLM_DAILY_BUDGET=0` for zero external AI calls in test environments.
   - `validateAndRenderTemplate()` enforces exact `eventType`, approved placeholders only, zero raw digits, and server-side rendering.
   - `answerMatchQuestion()` sanitizes input (NFKC + strips zero-width/bidi/control chars), pins `cycleId` and `asOfSeq`, chooses from 14 allowlisted tools, and renders numbers deterministically from stored state.
   - `consumeChatQuota()` enforces 5 msgs in ANY 10s via Postgres `pg_advisory_xact_lock` (or Redis Lua ZSET). `moderateChatMessage()` blocks severe abuse with `422` (never persisted/broadcast); clean banter degrades to `local-fallback` on outage while ambiguous text returns retryable `503`.
6. **16–18 min — Bonuses & measured tests (`client/public/sw.js`, `client/src/components/AskPanel.tsx`, `client/src/components/PushBell.tsx`, `tests/`)**
   - Offline PWA: `krikbuzz-shell-v3` precaches `192`/`512`/`maskable` PNG icons, `manifest.webmanifest` shortcuts (`/?open=play`, `/?open=talk`), and `/index.html`'s hashed `/assets/*` bundles (matched via `url.pathname` with `{ ignoreVary: true, ignoreSearch: true }`); never caches `/api/*` or `/ws`; prompts manual reload via `SwUpdateBanner` (`SKIP_WAITING`).
   - Voice Ask: `en-IN`/`hi-IN`/`mr-IN` picker, editable transcript through `/ask`, `speechSynthesis` speak toggle, and explicit unsupported-browser notice.
   - Wicket Web Push: header `PushBell` with `unsupported`/`unconfigured`/`denied`/`idle`/`subscribed` states, `GET /api/push/config`, admin-only audited `POST /api/push/test`, and zero-AI ball-data alerts with `404`/`410` pruning.
   - Measured checks: `43/43` unit tests, `11/11` Postgres integration tests, `contract`, `7/7` Playwright Chrome E2E tests, `37/37` live Chrome QA checks, `0` npm audit vulns, real gzip archive proof (`6` games / `1,485` balls, `721.4 KB` → `60.2 KB`, `12.0×`), and 50-client WS benchmark (`1,650` pairs, `0` missing/dup/OOO, p95 `15 ms`, max `57 ms`).
7. **18–20 min — Scaling & trade-offs (`ARCHITECTURE.md`, `server/src/realtime/redisBus.ts`)**
   - Measured frame size (~`494 B` JSON every `2.45s` → `0.408 events/s`) yields ~**`20.2 MB/s` (~`161 Mbps`)** raw broadcast egress at `100,000` concurrent fans before TLS overhead. Explain hot-match gateway sharding, single-room JSON serialization, bounded hot cache, and lossless gzip `ball_archives` (zero deletions).

## Three Core Walkthrough Questions (Prepared Answers)

1. **How does a reconnecting fan get every missed ball?**
   Suppose seq 41 was applied, seq 42–44 commit while offline, and seq 45 commits mid-replay. On reconnect (`/ws?matchId=demo&since=41`), `RealtimeHub.handleConnection()` adds the socket in `catching_up` mode with an empty buffer *before* reading `H=44`. Seq 45 queues in `buffer`. `replayRange()` streams 42, 43, 44 across `ball_archives` + hot `balls`. `drainBufferAndGoLive()` emits 45, checks `buffer.length === 0`, flips `mode='live'` synchronously, and sends `caught_up`. If a duplicate 44 or early gap arrives, `liveMatchReducer()` ignores `seq <= lastAppliedSeq` and repairs any gap via REST.
2. **How do you stop the AI inventing stats?**
   Commentary receives structured ball facts only (zero user text) and outputs `{ seq, eventType, template }` with approved placeholders and zero raw digits; `validateAndRenderTemplate()` rejects mismatched outcomes or forbidden words and renders numbers server-side. Ask routes through 14 allowlisted tools (`AskToolNameSchema`), executes deterministic code against the pinned `asOfSeq` snapshot, and refuses future/weather/prompt-injection queries. Slow LLM calls run outside the DB lock and never delay ball delivery.
3. **What breaks first at 100,000 fans?**
   On one Node box, socket memory, file descriptors, and outbound bandwidth (~`20.2 MB/s` / `161 Mbps` before TLS overhead at ~`494 B`/ball every `2.45s`) saturate first, followed by Postgres replay storms on restart. Fix by sharding a hot match across stateless WS gateways via Redis/NATS pub/sub, caching recent balls for catch-up, serializing each event once per gateway, updating leaderboards incrementally on over end, and sharing one AI commentary line per ball across every fan.

## Small Code Change to Try Live (with Proof Test)

Change exact prediction points from `10` to `12` in `shared/src/predictions.ts` (`scorePrediction`), update the expected exact score in `tests/unit/predictions.test.ts`, and run `npm test` to prove all 9 bucket boundary cases fail before updating the expectation and pass afterward.
