# Note for Devin: wiring watchlist alerts into Skeleton Merchant

Robert wants watchlist price alerts delivered as Discord DMs from Skeleton Merchant.
The site side is done; the bot side needs wiring. The bot code on GitHub
(krisadarkanddarker/SkeletonMerchant) stops at 2026-09-10 and has none of this, so
please push the live bot code there first.

## What the site already does

- The cron worker (`rooms/src/reminders.js`, `checkPriceAlerts`) checks every account's
  watchlist about every 15 minutes. On a new low at or under the target it writes a
  `notifications` row with `kind = 'watch'`, sends email (if on) and pings the
  account's Discord webhook (if set and Discord alerts are on).
- `GET /rooms/api/discord/feed?key=DISCORD_FEED_KEY` returns notifications from the
  last 2 hours (`kind` in `watch`, `craft`) for users with a `discord_id`:
  `{ events: [{ id, kind, text, link, created_at, discord_id, display_name }] }`.
  Watch events are already left out for players who switched Discord alerts off
  on `/watchlist/settings` (stored as `discord: false` in `users.email_prefs`).
- `discord_id` is set when a player signs in with Discord or connects Discord on the
  account page, so `/link` isn't needed for them.

## What the bot needs

1. Poll the feed every 30 to 60 seconds with the `DISCORD_FEED_KEY` secret
   (same value as the krisa-market Worker secret).
2. Remember the highest `id` already sent (the feed repeats events for 2 hours),
   and skip anything at or below it.
3. DM `discord_id` with `text` plus the link, for example
   "🔔 Price alert: 1 watchlist target hit — best: healing potion at 155g. https://blytharbazaar.com/".
4. If a DM fails (DMs closed, or no shared server), log it and move on.

## Also asked for by Robert (2026-12-20)

- `/link` should send players to connect Discord on their account page
  (https://blytharbazaar.com/rooms/account) instead of using a link code.
- A verify channel at the top of the server, visible only to unverified members, with
  the message: "Use /link to verify your Blythar Bazaar account and gain access to the
  rest of the server". Unverified members shouldn't see other channels. A Verified role
  given once the account is linked (`GET /rooms/api/discord/linked?key=...` lists linked
  ids) would unlock the rest. Give existing members the role first so nobody is locked out.

## Testing

Robert's account has a rare Potion of Healing on its watchlist with a 100,000g target,
so it hits on every new low. A test fired on 2026-12-21 at 13:50 UTC (bell and email
arrived; no Discord DM).
