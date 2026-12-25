# Submission Draft

## Three-Line Summary (verify ≤ 600 chars including spaces & newlines)

Krikbuzz Live is a mobile-first live T20 match centre with real-time WebSocket updates, gap-free cursor replay, next-over predictions, moderated chat, grounded Q&A, offline PWA, voice Ask, and wicket push.
Built with React, TypeScript, Tailwind, Express 5, native ws, and PostgreSQL (pg + row locks), with durable all-balls AI commentary lanes, allowlisted Ask tools, gzip archives, Redis scaling, and CSP hardening.
Live on Render + Aiven Postgres (0 drops across 1,800 WS pairs, p95 571 ms); next I would shard hot matches across Redis WS gateways and tune Postgres commit batching.

## Pre-Submission Checklist

- [x] Public GitHub repository created after 12:00 AM IST on 21 Dec 2026 (`https://github.com/AmeyTelkar/krikbuzz-live`)
- [x] Real, meaningful commits across 5 separate days (`2026-12-21`, `22`, `23`, `24`, `25`)
- [x] `npm run secret-scan` passes before every push (`0` dist/source hits; Gitleaks & CodeQL green on GitHub Actions)
- [x] Local Tier 1, Tier 2, Security, Admin Console, Profile Menu, Clear Chat, Commentary toggles, and all 3 Bonus features verified (`43/43` unit, `11/11` integration, `37/37` Chrome QA, `0` npm audit vulns)
- [x] Fresh Light, Dark, Mobile, Admin Console, Admin Login, Profile Menu, and Bonus screenshots committed
- [x] Deployed always-on public HTTPS URL (`https://krikbuzz-live-wkq3.onrender.com`, Render Free Docker + Aiven Free Postgres)
- [x] Managed Postgres provisioned (`PG_SSL=true`, `PG_SSL_REJECT_UNAUTHORIZED=false`, `PG_POOL_MAX=10`), migrations `001`-`003` & seed verified, `demo` advancing live
- [x] Private host env vars set (`LLM_API_KEY` on Groq Free plan with `LLM_DAILY_BUDGET=50` split `25/25`, fresh `JWT_SECRET`, fresh `VAPID_*` keys)
- [x] `npm run contract -- --url https://krikbuzz-live-wkq3.onrender.com` passed
- [x] Live 50-client WS test (`1,800` pairs, `0` missing/dup/OOO, p50 `388 ms`, p95 `571 ms`, max `1,057 ms` on `0.1 CPU` Free Tier) recorded honestly in `docs/verification.md`
- [x] Live 10-client reconnect replay (`270` pairs, `0` missing/dup/OOO, max `635 ms`) passed all thresholds
- [x] Live Chrome QA desktop (`1440px`) + mobile (`390px`, `0px` overflow) + HTTPS offline PWA reload (`krikbuzz-shell-v3`) passed
- [ ] Add free UptimeRobot 5-min ping to `https://krikbuzz-live-wkq3.onrender.com/api/health` to stay awake through 31 Jan 2027
- [x] README updated with live URL and live benchmark numbers before final portal submission
- [ ] Submit portal form manually before **Sun 27 Dec, 11:59 PM IST** (incognito spot-check first)
