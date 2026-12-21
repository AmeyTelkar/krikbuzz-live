# AI Usage Log

Distinguishes **development-time AI assistance** from **in-product hosted LLM calls**.

## 1. Development-Time AI Assistance

- **Date:** 2026-12-21
- **Assistant:** Google Antigravity coding agent (running Gemini model selected in session)
- **Tasks assisted:**
  - Compared `Krikbuzz-Live-Antigravity-FINALClaude.md` and `Krikbuzz-Live-Final-Prompt.md`, identified 7 concrete conflicts (ORM vs plain `pg`, viewer-gated vs always-on AI, moderation fallback vs fail-closed 503, 5-game retention vs unlimited history, ball JSON schema, auth token policy, pacing), and confirmed a hybrid resolution with the developer.
  - Scaffolded npm workspaces monorepo (`shared`, `server`, `client`), Docker Compose (`postgres` + `scale` profile with Redis + Nginx), multi-stage `Dockerfile`, GitHub Actions CI, `.env.example`, and `.gitignore`.
  - Implemented pure cricket reducer, prediction scoring & window math, plain `pg` SQL migration & idempotent seed, transactional simulator engine & scheduler, native `ws` replay hub, Redis pub/sub adapter, moderation & AI guards, Express 5 API, React 19 broadcast UI, verification scripts (`secret-scan.mjs`, `contract.mjs`, `loadtest.mjs`), unit/integration/E2E test suites, and documentation.
- **Checks actually executed in session:** `npm install`, `npm run secret-scan`, `npm run typecheck`, `npm run lint`, `npm test` (unit tests), and production builds (`shared`, `server`, `client`).
- **Pending human review & live verification:** Database integration tests, live LLM smoke test, Playwright responsive screenshots, deployment, 50-client public WSS latency test, and walkthrough rehearsal.

## 2. In-Product Hosted LLM Usage

- **Provider adapter:** Single OpenAI-compatible HTTP client (`server/src/ai/provider.ts`) configured via `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, and `LLM_DAILY_BUDGET`.
- **Default `.env.example` target:** `gemini-2.5-flash-lite` via Gemini's OpenAI-compatible endpoint (key intentionally blank in `.env.example`; works cleanly in deterministic template/fallback mode when unconfigured).
- **In-product features:**
  1. **Per-ball commentary (`server/src/ai/commentary.ts`):** Viewer-gated (`connections > 0`) and budget-gated (`LLM_DAILY_BUDGET`). Constrained placeholder JSON validated strictly before server-side rendering.
  2. **Chat moderation (`server/src/chat/moderation.ts`):** Severe-abuse precheck runs deterministically first; remaining messages go to structured LLM JSON moderation with `local-fallback` on outage (ambiguous phrases return retryable `503`).
  3. **Ask the match (`server/src/ai/ask.ts`):** Intent classification ONLY across 14 allowlisted server tools; zero model-generated SQL or numbers.
- **Data boundary:** API keys, passwords, emails, and chat history are never sent into commentary or Ask prompts, and secrets are redacted by Pino (`server/src/logger.ts`).
