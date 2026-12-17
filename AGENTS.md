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

## Deploy pipeline — Git is the only source of truth

- GitHub repo: `krisadarkanddarker/BlytharBazaar`, branch `main`.
- Cloudflare Workers Builds watches `main` (root `/`): every merge auto-runs
  `npx opennextjs-cloudflare build` then `npx opennextjs-cloudflare deploy`
  (~2 min; a failed build keeps the last good version live).
- **Never deploy from a local machine.** No `wrangler deploy`, no
  `npm run deploy:cf` — a local deploy on Dec 17 temporarily replaced the
  live site with an older copy. The merge IS the deploy; Krisa's merge is
  the go-ahead.
- **Never push straight to `main`, never edit the live Worker** in the
  Cloudflare dashboard or via API. Always: `devin/<topic>` branch → PR →
  Krisa merges.
- To undo: revert the PR on GitHub and merge the revert.
- Secrets live only in Cloudflare (Worker → Settings → Variables and
  Secrets): `DARKERDB_API_KEY`, plus rooms-worker secrets
  `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_SECRET`, `RESEND_API_KEY`,
  `ADMIN_CODE`. New secrets: ask Krisa to add them in Cloudflare.
- Ask Krisa before changing DNS, domains, Worker settings or build settings.
- `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` and `NEXT_PUBLIC_SITE_URL` are unset, so
  robots/sitemap use the workers.dev address — setting them is a build
  setting change, ask first.
- The Worker has an unused secret whose name looks like a key — leave it.

## Local commands

- `npm ci` install · `npm run dev` dev server
- `npm run build:cf` + `npm run preview:cf` to test the real Cloudflare
  build before opening a PR
- Local secrets: `.dev.vars` / `.env.local` (git-ignored)

## Conventions

- Tailwind + dark green/gold theme; Solmoe KimDaeGeon is self-hosted in
  `public/fonts/` (do not switch back to Google Fonts for it).
- Phone layout fixes live at the bottom of `app/globals.css` — keep them.
- Header nav uses plain `<a>` for `/rooms` links (separate Worker = full
  page load, not Next `<Link>`).
- DarkerDB rate limit: ~60 req/min shared across all visitors — the proxy
  caches responses; keep client fetches minimal and reuse `itemCache`.

## Working alongside other agents

- Claude works in this repo on `claude/<topic>` branches; Devin uses
  `devin/<topic>` branches. Never push to the other agent's branches.
- Claude owns the `blythar-rooms` Worker and room-board features; Devin
  works on `main`-bound PRs here. Krisa decides which tasks go where.
- One task per PR. If two open PRs touch the same file, the second to merge
  updates its branch from `main` first.
- Every new or changed page needs a phone-width layout check before it's
  called ready (Krisa's rule).
- Before starting work: `git fetch origin && git checkout main &&
  git reset --hard origin/main` — `main` must match `origin/main`. Never
  force-push or rewrite history. Local `local-snapshot` branch preserves
  an old local tree.
- The glassy animation styles drafted Dec 16–17 are NOT live and NOT in the
  repo — treat as an idea, not a change to restore.
