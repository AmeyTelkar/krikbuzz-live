# Submission Draft

## Three-Line Summary (verify ≤ 600 chars including spaces & newlines)

Krikbuzz Live is a mobile-first live T20 match centre with sub-second WebSocket updates, ordered replay, next-over predictions, moderated chat, grounded Q&A, offline PWA, voice Ask, and wicket push.
Built with React, TypeScript, Tailwind, Express 5, native ws, and PostgreSQL (plain pg + row locks), with durable all-balls AI commentary lanes, allowlisted Ask tools, gzip archives, Redis scaling, and security hardening.
Next, I will deploy to always-on HTTPS hosting with managed Postgres on 26 Dec and verify the live 50-client WSS test, incognito flow, and real HTTPS push delivery.

## Pre-Submission Checklist

- [x] Public GitHub repository created after 12:00 AM IST on 21 Dec 2026 (`https://github.com/AmeyTelkar/krikbuzz-live`)
- [x] Real, meaningful commits across 5 separate days (`2026-12-21`, `22`, `23`, `24`, `25`)
- [x] `npm run secret-scan` passes before every push (`0` dist/source hits; Gitleaks & CodeQL green on GitHub Actions)
- [x] Local Tier 1, Tier 2, Security, Admin Console, Profile Menu, Clear Chat, Commentary toggles, and all 3 Bonus features verified (`43/43` unit, `11/11` integration, `37/37` Chrome QA, `0` npm audit vulns)
- [x] Fresh Light, Dark, Mobile, Admin Console, Admin Login, Profile Menu, and Bonus screenshots committed
- [ ] Deployed always-on public HTTPS URL active through 31 Jan 2027 (Render Free + Aiven Free Postgres via `render.yaml`)
- [ ] Managed Postgres provisioned (`PG_SSL=auto`, `PG_POOL_MAX=10`), migrations & seed verified, `demo` advancing live
- [ ] Private host env vars set (`LLM_API_KEY` on Free plan with `LLM_DAILY_BUDGET=50` split `25/25` or `0` for zero calls, fresh `JWT_SECRET`, fresh `VAPID_*` keys)
- [ ] `npm run contract -- --url <LIVE_URL>` passed
- [ ] `npm run loadtest -- --url <LIVE_URL> --clients 50 --seconds 90` passed + output saved
- [ ] `npm run loadtest -- --url <LIVE_URL> --clients 50 --seconds 90 --reconnect 10` passed
- [ ] Incognito mobile (390px) & desktop (1440px) walkthrough + live HTTPS Web Push & Lighthouse PWA check
- [ ] README updated with live URL and live benchmark numbers before final portal submission
