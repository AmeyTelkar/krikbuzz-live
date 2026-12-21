# Submission Draft

## Three-Line Summary (verify ≤ 600 chars including spaces & newlines)

Krikbuzz Live is a mobile-first simulated T20 cricket match centre with live WebSocket ball updates, ordered replay, next-over predictions, moderated fan chat, and grounded match Q&A.
Built with React, TypeScript, Tailwind, Express, native ws, and PostgreSQL (plain pg + row locks), with viewer-gated LLM commentary, allowlisted Ask tools, Redis scaling, and tests.
Next, I will deploy to always-on hosting with managed Postgres and a live LLM key, run the 50-client latency check and incognito walkthrough, and add Web Push keys.

## Pre-Submission Checklist

- [ ] Public GitHub repository created after 12:00 AM IST on 21 Dec 2026
- [ ] Real, meaningful commits across 5 separate days (never fabricated/backdated)
- [ ] `npm run secret-scan` passes before every push (and Gitleaks in CI)
- [ ] Deployed always-on public URL (no sleeping free tier or laptop tunnel) active through 31 Jan 2027
- [ ] Managed Postgres provisioned, migrations & seed run, `demo` advancing automatically
- [ ] Hosted `LLM_API_KEY` set & verified on commentary, moderation, and Ask
- [ ] `npm run contract -- --url <LIVE_URL>` passed
- [ ] `npm run loadtest -- --url <LIVE_URL> --clients 50 --seconds 90` passed + JSON saved
- [ ] `npm run loadtest -- --url <LIVE_URL> --clients 50 --seconds 90 --reconnect 10` passed
- [ ] Incognito mobile (390px) & desktop (1440px) walkthrough completed + screenshots saved
- [ ] README updated with live URL, verified screenshots, and disposable test logins
