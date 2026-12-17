# blythar-rooms

Custom Play room board for Blythar Bazaar, served under `/rooms`. A separate Cloudflare Worker, not part of krisa-market.

## Run locally
    npm install
    printf 'SKIP_TURNSTILE=1\nTURNSTILE_SITE_KEY=1x00000000000000000000AA\nIP_SALT=local\nADMIN_EMAILS=you@example.com\n' > .dev.vars
    npx wrangler d1 migrations apply blythar-rooms --local
    npx wrangler dev --local
Open http://localhost:8787/rooms/. Tests in `tests/` run against that server, in this order after `sh tests/reset.sh`: flow, auth, extra, verify, profile, discord, admin-device (`node tests/<name>.mjs`). `tests/stepper.mjs` drives the verify steps in jsdom. Local tests need these extra lines in .dev.vars: `ADMIN_CODE=111111` (a test code, not the real one) and `VISION_MOCK` (a JSON map from a fixture image's sha256 to `{name, level}`), because the AI binding doesn't run locally. The discord test also needs `DISCORD_MOCK=1`, `DISCORD_CLIENT_ID=mock-local` and `DISCORD_CLIENT_SECRET=mock-local` (local only; never set DISCORD_MOCK on Cloudflare).

## Before going live (each needs the owner's yes)
1. Create D1 database `blythar-rooms` and KV namespace for screenshots; put their ids in wrangler.toml.
2. `npx wrangler d1 migrations apply blythar-rooms --remote`
3. Secrets with `npx wrangler secret put NAME`: ADMIN_CODE, IP_SALT, TURNSTILE_SECRET (copy it from the "Blythar Bazaar room board" Turnstile widget on Cloudflare), GOOGLE_CLIENT_SECRET (Robert enters it himself; GOOGLE_CLIENT_ID is already in wrangler.toml), DISCORD_CLIENT_SECRET (Robert enters it himself; DISCORD_CLIENT_ID is in wrangler.toml), RESEND_API_KEY.
4. Vars in wrangler.toml: TURNSTILE_SITE_KEY (real key, already set), ADMIN_EMAILS (comma list), EMAIL_FROM (verified sender).
5. OAuth redirect URLs: https://blytharbazaar.com/rooms/auth/google/callback and https://blytharbazaar.com/rooms/auth/discord/callback
6. Workers AI: the `[ai]` binding reads screenshots (model in src/vision.js). Test it on real screenshots before launch; BOT_DAILY_LIMIT caps bot reads for the whole site per day ("Site Limit Reached, Try again Tomorrow"), and each account gets 5 verification uploads per day ("Account Limit Reached, Try again Tomorrow"). Both reset at 00:00 UTC, when the Workers AI free allowance resets, and the verify page shows a countdown.
7. Uncomment the route in wrangler.toml and deploy.
