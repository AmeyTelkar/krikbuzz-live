# AI Usage Log

Distinguishes **development-time AI assistance** from **in-product hosted LLM calls**.

- **Last updated:** 2026-12-25

## 1. Development-Time AI Assistance

- **Assistant:** Google Antigravity coding agent (running Gemini model selected in session)
- **Timeline:** 2026-12-21 through 2026-12-25 (5 consecutive real commit days)
- **Tasks assisted:**
  - Reconciled `Krikbuzz-Live-Antigravity-FINALClaude.md` and `Krikbuzz-Live-Final-Prompt.md` (plain `pg` + SQL migrations, durable all-balls AI jobs, lossless gzip archives, exact ball JSON schema, evaluator-restricted `demo` admin).
  - Built npm workspaces monorepo (`shared`, `server`, `client`), `Dockerfile`, `docker-compose.yml`, `render.yaml`, GitHub Actions CI (`npm ci`, Gitleaks, `npm audit`, Postgres service container), CodeQL, Dependabot, `.env.example`, and `.gitignore`.
  - Implemented pure cricket reducer, prediction locking/scoring, transactional simulator engine & scheduler, native `ws` replay hub, Redis pub/sub adapter, moderation & AI guards, Express 5 API, React 19 broadcast UI (Light & Dark themes, draggable 3D ball, Glove Drawers, commentary `Hide text / Pause`, `Clear Chat`, `ProfileMenu`, dedicated `Admin Login` tab, redesigned `Admin Console`), all 3 Bonus features (Offline PWA, Voice Ask `en-IN`/`hi-IN`/`mr-IN`, Wicket Web Push), security hardening, tests, and docs.
- **Checks actually executed locally:** `npm run secret-scan`, `npm audit --audit-level=high` (`0` vulnerabilities), `npm run typecheck`, `npm run lint`, `npm test` (`43/43` unit), `npm run test:integration` (`11/11` Postgres), `npm run contract`, 50-client WS `loadtest`, Playwright Chrome E2E (`glove-drawers`, `security-xss`, `bonus-features`), and `37/37` live Chrome QA checks.
- **Still pending live deployment checks (26 Dec):** Deploying to Render Free + Aiven Free Postgres and running `contract`, 50-client WSS `loadtest`, incognito walkthrough, and HTTPS Web Push on the public URL.

## 2. In-Product Hosted LLM Usage

- **Provider adapter:** Single OpenAI-compatible HTTP client (`server/src/ai/provider.ts`) configured via `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_DAILY_BUDGET`, `LLM_COMMENTARY_DAILY_BUDGET`, and `LLM_RESERVED_DAILY_BUDGET`.
- **Tested free-tier provider (local `.env` only, never committed):** Groq (`https://api.groq.com/openai/v1`, model `openai/gpt-oss-20b`, `reasoning_effort: "low"`).
- **Default `.env.example`:** Blank `LLM_API_KEY` (runs cleanly in deterministic template/fallback mode). Set `LLM_DAILY_BUDGET=0` in any test/staging environment for zero outbound LLM calls.
- **In-product features (separate lanes so commentary never starves chat/Ask/summaries):**
  1. **Per-ball commentary (`server/src/ai/commentary.ts`):** Durable `commentary_jobs` queued for **every** ball (including zero viewers), processed newest-first in batches with TTL (`expired_template`) and capped backoff under `LLM_COMMENTARY_DAILY_BUDGET`. Prompts receive structured ball facts only (zero user text); model returns placeholder templates validated strictly before server-side rendering. Local DB recorded `400` `ai_complete` balls cleanly under the cap.
  2. **Chat moderation (`server/src/chat/moderation.ts`):** Applies NFKC/zero-width/bidi/control-char stripping (`sanitizeUserText`), runs deterministic severe-abuse screening first (`422`), then calls structured JSON LLM moderation in the reserved lane. On outage/budget exhaustion: clear abuse → `422`, ambiguous text → retryable `503`, clean banter → approved with `moderation_source = 'local-fallback'`.
  3. **Ask the match (`server/src/ai/ask.ts`):** Intent classification ONLY across 14 allowlisted server tools (`AskToolNameSchema`); zero model-generated SQL or numbers.
  4. **Innings summaries (`server/src/ai/summary.ts`):** Evidence-backed 3-highlight summary stored per `(match_id, cycle_id, innings)` in the reserved lane.
- **Data boundary:** `LLM_API_KEY`, `VAPID_PRIVATE_KEY`, passwords, emails, and request bodies are never sent into commentary or Ask prompts and are redacted by Pino (`server/src/logger.ts`). Never commit provider keys to GitHub — paste them solely into your host's private Environment Variables panel.
