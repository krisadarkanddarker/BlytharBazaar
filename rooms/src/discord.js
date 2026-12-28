// Discord bot integration ("Skeleton Merchant"). The bot polls a feed of
// personal notifications (watchlist hits, craft alerts) and links Discord
// accounts via short codes so it can DM users on the site.
import { json, fail, readJson, randomId, rateLimited, ipHash, emailPref } from './util.js';

// Bot-only endpoints share one secret (DISCORD_FEED_KEY). The bot can send it
// as ?key=… (what it does today) or in an x-bot-key header. Compared in
// constant time so the key can't be guessed one character at a time.
function botKeyOk(req, env, url) {
  const want = env.DISCORD_FEED_KEY || '';
  const got = req.headers.get('x-bot-key') || url.searchParams.get('key') || '';
  if (!want || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

const CODE_TTL = 15 * 60 * 1000;
const FEED_KINDS = ['watch', 'craft'];
const FEED_WINDOW = 2 * 3600 * 1000;
// Site accounts allowed to delete mirrored Discord announcements.
const ADMIN_IDS = new Set((process.env.SITE_ADMIN_IDS || 'HYmOt8cegF881vI3').split(',').map(s => s.trim()).filter(Boolean));

// POST /api/me/discord/code — signed-in user mints a one-time link code.
async function apiDiscordCode(env, ctx) {
  if (!ctx.user) return fail('Sign in first.', 401);
  const code = randomId(4).toUpperCase().replace(/[^A-Z0-9]/g, 'X');
  const now = Date.now();
  await env.DB.prepare('DELETE FROM discord_link_codes WHERE user_id = ? OR expires_at < ?').bind(ctx.user.id, now).run();
  await env.DB.prepare('INSERT INTO discord_link_codes (code, user_id, created_at, expires_at) VALUES (?,?,?,?)')
    .bind(code, ctx.user.id, now, now + CODE_TTL).run();
  return json({ code, expires_in: CODE_TTL / 1000 });
}

// POST /api/discord/link?key=… — the bot calls this after /link <code>.
// Body: { code, discord_id, discord_name }
// Bot-only: discord_id is taken on the bot's word, so without the key anyone
// could attach someone else's Discord account to their own site account.
async function apiDiscordLink(req, env, url) {
  if (!botKeyOk(req, env, url)) return fail('Not found.', 404);
  const ip = await ipHash(req, env);
  if (await rateLimited(env, ip, 'dcblink', 10, 60 * 1000)) return fail('Too many attempts. Try again in a minute.', 429);
  const b = await readJson(req);
  const code = String(b.code || '').trim().toUpperCase();
  const discordId = String(b.discord_id || '').trim();
  const discordName = String(b.discord_name || '').trim().slice(0, 40) || null;
  if (!/^[A-Z0-9]{6,12}$/.test(code) || !/^\d{5,25}$/.test(discordId)) return fail('Invalid link request.', 400);
  const row = await env.DB.prepare('SELECT user_id FROM discord_link_codes WHERE code = ? AND expires_at > ?').bind(code, Date.now()).first();
  if (!row) return fail('That code is invalid or expired. Generate a new one on your account page.', 404);
  const owner = await env.DB.prepare('SELECT id FROM users WHERE discord_id = ?').bind(discordId).first();
  if (owner && owner.id !== row.user_id) return fail('That Discord account is already linked to another user.', 409);
  await env.DB.prepare('UPDATE users SET discord_id = ?, discord_name = ? WHERE id = ?').bind(discordId, discordName, row.user_id).run();
  await env.DB.prepare('DELETE FROM discord_link_codes WHERE code = ?').bind(code).run();
  const u = await env.DB.prepare('SELECT display_name FROM users WHERE id = ?').bind(row.user_id).first();
  return json({ ok: true, display_name: u?.display_name || null });
}

// POST /api/discord/announce?key=… — bot pushes a Discord announcement
// (shared-secret auth, same key as the feed).
async function apiDiscordAnnounce(req, env, url) {
  if (!botKeyOk(req, env, url)) return fail('Not found.', 404);
  const b = await readJson(req);
  const discordId = String(b.id || '');
  const content = String(b.content || '').trim().slice(0, 1500);
  if (!/^\d{5,25}$/.test(discordId) || !content) return fail('Invalid announcement.', 400);
  const author = String(b.author || 'Discord').slice(0, 40);
  const createdAt = Number(b.created_at) || Date.now();
  const image = String(b.image || '').trim();
  const imageUrl = /^https:\/\//.test(image) ? image.slice(0, 500) : null;
  const link = String(b.link || '').trim();
  const linkUrl = /^https:\/\//.test(link) ? link.slice(0, 500) : null;
  await env.DB.prepare(`INSERT INTO discord_announcements (discord_id, author, content, image_url, link_url, created_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(discord_id) DO UPDATE SET author = excluded.author, content = excluded.content, image_url = excluded.image_url, link_url = excluded.link_url, created_at = excluded.created_at`)
    .bind(discordId, author, content, imageUrl, linkUrl, createdAt).run();
  return json({ ok: true });
}

// GET /api/discord/announcements — public, latest announcements for the bulletin.
async function apiDiscordAnnouncements(env, ctx) {
  const { results } = await env.DB.prepare(
    'SELECT discord_id AS id, author, content, image_url AS image, link_url AS link, created_at FROM discord_announcements ORDER BY created_at DESC LIMIT 50'
  ).all();
  return json({ announcements: results || [], can_delete: !!(ctx.user && ADMIN_IDS.has(ctx.user.id)) });
}

// POST /api/discord/announcements/delete — admin removes a mirrored announcement.
// Body: { id }  (id is the Discord message id)
async function apiDiscordAnnouncementDelete(req, env, ctx) {
  if (!ctx.user || !ADMIN_IDS.has(ctx.user.id)) return fail('Not found.', 404);
  const b = await readJson(req);
  const id = String(b.id || '');
  if (!/^\d{5,25}$/.test(id)) return fail('Invalid announcement id.', 400);
  await env.DB.prepare('DELETE FROM discord_announcements WHERE discord_id = ?').bind(id).run();
  return json({ ok: true });
}

const TRADE_KINDS = ['wts', 'wtb'];
const TRADE_STATUSES = ['open', 'sold', 'cancelled', 'removed'];

// POST /api/discord/trade?key=… — bot pushes/updates a WTS or WTB listing.
// Body: { id, kind, discord_id, author, item, rarity, price, description, status, created_at }
async function apiDiscordTrade(req, env, url) {
  if (!botKeyOk(req, env, url)) return fail('Not found.', 404);
  const b = await readJson(req);
  const id = String(b.id || '').slice(0, 64);
  const status = String(b.status || 'open');
  if (!id || !TRADE_STATUSES.includes(status)) return fail('Invalid trade listing.', 400);
  const now = Date.now();
  if (status === 'removed') {
    await env.DB.prepare("UPDATE discord_trades SET status = 'removed', updated_at = ? WHERE id = ?").bind(now, id).run();
    return json({ ok: true });
  }
  const kind = String(b.kind || '');
  const discordId = String(b.discord_id || '');
  const item = String(b.item || '').trim().slice(0, 120);
  if (!TRADE_KINDS.includes(kind) || !/^\d{5,25}$/.test(discordId) || !item) {
    return fail('Invalid trade listing.', 400);
  }
  await env.DB.prepare(
    `INSERT INTO discord_trades (id, kind, discord_id, author, item, rarity, price, description, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, discord_id=excluded.discord_id, author=excluded.author,
       item=excluded.item, rarity=excluded.rarity, price=excluded.price, description=excluded.description,
       status=excluded.status, updated_at=excluded.updated_at`
  ).bind(
    id, kind, discordId,
    String(b.author || '').slice(0, 40) || null,
    item,
    String(b.rarity || '').slice(0, 40) || null,
    String(b.price || '').slice(0, 80) || null,
    String(b.description || '').slice(0, 500) || null,
    status,
    Number(b.created_at) || now,
    now,
  ).run();
  return json({ ok: true });
}

// GET /api/discord/trades — public, open Discord WTS/WTB listings for the site.
async function apiDiscordTrades(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, kind, discord_id, author, item, rarity, price, description, status, created_at
     FROM discord_trades WHERE status = 'open' ORDER BY created_at DESC LIMIT 100`
  ).all();
  return json({ trades: results || [] });
}

// POST /api/discord/rep?key=… — bot pushes trade reputation scores.
// Body: { entries: { discord_id: { rep, votes } } }
async function apiDiscordRep(req, env, url) {
  if (!botKeyOk(req, env, url)) return fail('Not found.', 404);
  const b = await readJson(req);
  const entries = b.entries && typeof b.entries === 'object' ? b.entries : {};
  const now = Date.now();
  const stmt = env.DB.prepare(`INSERT INTO discord_rep (discord_id, rep, votes, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(discord_id) DO UPDATE SET rep = excluded.rep, votes = excluded.votes, updated_at = excluded.updated_at`);
  let n = 0;
  for (const [id, e] of Object.entries(entries).slice(0, 500)) {
    if (!/^\d{5,25}$/.test(id)) continue;
    await stmt.bind(id, Math.round(Number(e?.rep) || 0), Math.round(Number(e?.votes) || 0), now).run();
    n++;
  }
  return json({ ok: true, updated: n });
}

// POST /api/discord/verify?key=… — bot checks if a Discord user is linked to
// a site account. Body: { discord_id } → { linked, name }
async function apiDiscordVerify(req, env, url) {
  if (!botKeyOk(req, env, url)) return fail('Not found.', 404);
  const b = await readJson(req);
  const discordId = String(b.discord_id || '');
  if (!/^\d{5,25}$/.test(discordId)) return fail('Invalid Discord id.', 400);
  const u = await env.DB.prepare('SELECT display_name FROM users WHERE discord_id = ?').bind(discordId).first();
  return json({ linked: !!u, name: u?.display_name || null });
}

// GET /api/discord/linked?key=… — bot sweep: all linked discord_ids + display
// names, so it can verify members who linked without running /verify.
async function apiDiscordLinked(req, env, url) {
  if (!botKeyOk(req, env, url)) return fail('Not found.', 404);
  const { results } = await env.DB.prepare(
    'SELECT discord_id AS id, display_name AS name FROM users WHERE discord_id IS NOT NULL LIMIT 2000'
  ).all();
  return json({ members: results || [] });
}

// GET /api/discord/feed?key=… — bot-only poll of recent personal alerts.
// Returns notifications for users who linked Discord, with discord_id so the
// bot can DM them. Shared-secret auth via DISCORD_FEED_KEY.
async function apiDiscordFeed(req, env, url) {
  if (!botKeyOk(req, env, url)) return fail('Not found.', 404);
  const since = Date.now() - FEED_WINDOW;
  const { results } = await env.DB.prepare(
    `SELECT n.id, n.kind, n.text, n.link, n.created_at, u.discord_id, u.display_name, u.email_prefs
     FROM notifications n JOIN users u ON u.id = n.user_id
     WHERE n.kind IN (${FEED_KINDS.map(() => '?').join(',')}) AND n.created_at > ? AND u.discord_id IS NOT NULL
     ORDER BY n.created_at ASC LIMIT 50`
  ).bind(...FEED_KINDS, since).all();
  // Watchlist alerts honor the player's Discord switch on /watchlist/settings.
  const events = (results || [])
    .filter((e) => e.kind !== 'watch' || emailPref(e.email_prefs, 'discord'))
    .map(({ email_prefs, ...e }) => e);
  return json({ events });
}

export async function discordRoutes(req, env, ctx, url, path) {
  const m = req.method;
  let p;
  if (path === '/api/me/discord/code' && m === 'POST') return apiDiscordCode(env, ctx);
  if (path === '/api/discord/link' && m === 'POST') return apiDiscordLink(req, env, url);
  if (path === '/api/discord/feed' && m === 'GET') return apiDiscordFeed(req, env, url);
  if (path === '/api/discord/announce' && m === 'POST') return apiDiscordAnnounce(req, env, url);
  if (path === '/api/discord/trade' && m === 'POST') return apiDiscordTrade(req, env, url);
  if (path === '/api/discord/trades' && m === 'GET') return apiDiscordTrades(env);
  if (path === '/api/discord/rep' && m === 'POST') return apiDiscordRep(req, env, url);
  if (path === '/api/discord/verify' && m === 'POST') return apiDiscordVerify(req, env, url);
  if (path === '/api/discord/linked' && m === 'GET') return apiDiscordLinked(req, env, url);
  if (path === '/api/discord/announcements' && m === 'GET') return apiDiscordAnnouncements(env, ctx);
  if (path === '/api/discord/announcements/delete' && m === 'POST') return apiDiscordAnnouncementDelete(req, env, ctx);
  if ((p = path.match(/^\/api\/discord\/unlink$/)) && m === 'POST') {
    if (!ctx.user) return fail('Sign in first.', 401);
    await env.DB.prepare('UPDATE users SET discord_id = NULL, discord_name = NULL WHERE id = ?').bind(ctx.user.id).run();
    return json({ ok: true });
  }
  return null;
}
