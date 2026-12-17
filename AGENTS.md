# Blythar Bazaar — project map for AI agents

Dark and Darker community marketplace site, live at https://blytharbazaar.com.

## Architecture — TWO separate Cloudflare Workers

1. **`krisa-market`** (this repo) — the main site.
   - Next.js 16 (App Router) deployed via `@opennextjs/cloudflare`.
   - Pages: `/` (home: listings ticker, trade chat preview, watchlist, patch news),
     `/market` (filterable listings browser), `/item-check`, `/kit-builder`,
     `/trade-chat`.
   - All DarkerDB traffic goes through the proxy route
     `app/api/ddb/[...path]/route.ts` → `api.darkerdb.com`.
   - API key comes from the `DARKERDB_API_KEY` secret — **never commit it**.
   - Shared client-side item cache: `app/lib/itemCache.ts`.

2. **`blythar-rooms`** (NOT in this repo) — the Custom Play room board at
   `/rooms`, built and deployed separately (by Claude). It has its own
   database (D1), storage (R2), secrets, and deploy pipeline. Do not recreate
   or modify it from this repo.

## Deploy pipeline

- GitHub repo: `krisadarkanddarker/BlytharBazaar`, branch `main`.
- Cloudflare Workers Builds is connected: merging to `main` auto-runs
  `npx opennextjs-cloudflare build` then `npx opennextjs-cloudflare deploy`.
- Manual deploy from this folder also works: `npm run deploy:cf`.
- **Rule: everything must go through GitHub.** Any change deployed straight
  to Cloudflare that isn't in `main` will be wiped by the next build.
- Secrets live only in Cloudflare (Worker → Settings → Variables and Secrets):
  `DARKERDB_API_KEY`, plus rooms-worker secrets `GOOGLE_CLIENT_SECRET`,
  `DISCORD_CLIENT_SECRET`, `RESEND_API_KEY`, `ADMIN_CODE`.

## Conventions

- Tailwind + dark green/gold theme; Solmoe KimDaeGeon is self-hosted in
  `public/fonts/` (do not switch back to Google Fonts for it).
- Phone layout fixes live at the bottom of `app/globals.css` — keep them.
- Header nav uses plain `<a>` for `/rooms` links (separate Worker = full
  page load, not Next `<Link>`).
- DarkerDB rate limit: ~60 req/min shared across all visitors — the proxy
  caches responses; keep client fetches minimal and reuse `itemCache`.

## Working alongside other agents

- Claude owns the `blythar-rooms` Worker and room-board features.
- Devin/other agents work in this repo on `main`-bound branches → PR → merge.
- Before starting work: `git fetch origin && git status` — `main` must match
  `origin/main`. Never force-push or rewrite history (web uploads have done
  this before; local `local-snapshot` branch preserves an old local tree).
