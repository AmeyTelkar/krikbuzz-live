# Submission Draft

## Three-Line Summary (verify ≤ 600 chars including spaces & newlines)

Krikbuzz Live is a mobile-first live T20 match centre with sub-second WebSocket updates, ordered replay, next-over predictions, moderated chat, grounded Q&A, offline PWA, voice Ask, and wicket push.
Built with React, TypeScript, Tailwind, Express 5, native ws, and PostgreSQL (plain pg + row locks), with durable all-balls AI commentary lanes, allowlisted Ask tools, gzip archives, Redis scaling, and security hardening.
Next, I will deploy to always-on HTTPS hosting with managed Postgres on 26 Dec and verify the live 50-client WSS test, incognito flow, and real HTTPS push delivery.

## Pre-Submission Checklist

- [x] Public GitHub repository created after 12:00 AM IST on 21 Dec 2026 (`https://github.com/AmeyTelkar/krikbuzz-live`)
- [ ] Real, meaningful commits across 5 separate days (21, 22, 23, and 24 Dec done; 1 more day remaining on 25/26 Dec)
- [x] `npm run secret-scan` passes before every push (`0` dist/source hits; Gitleaks runs in CI; `LLM_API_KEY` & `VAPID_PRIVATE_KEY` never committed)
- [x] Local Tier 1, Tier 2, Security, and all 3 Bonus features built and verified (`43/43` unit, `10/10` integration, `7/7` Playwright E2E, `0` npm audit vulns)
- [ ] Deployed always-on public HTTPS URL active through 31 Jan 2027 (scheduled 26 Dec)
- [ ] Managed Postgres provisioned (`PG_SSL=auto`, `PG_POOL_MAX=10` on Aiven Free), migrations & seed run, `demo` advancing automatically
- [ ] Private host env vars set (`LLM_API_KEY` on Free plan with budget cap or `LLM_DAILY_BUDGET=0` for zero calls, fresh `JWT_SECRET`, fresh `VAPID_*` keys)
- [ ] `npm run contract -- --url <LIVE_URL>` passed
- [ ] `npm run loadtest -- --url <LIVE_URL> --clients 50 --seconds 90` passed + output saved
- [ ] `npm run loadtest -- --url <LIVE_URL> --clients 50 --seconds 90 --reconnect 10` passed
- [ ] Incognito mobile (390px) & desktop (1440px) walkthrough + live HTTPS Web Push & Lighthouse PWA check
- [ ] README updated with live URL and live benchmark numbers before final portal submission
