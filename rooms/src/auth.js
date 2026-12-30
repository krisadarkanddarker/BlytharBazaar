// Sign-in: Google, Discord and emailed one-time links. Sessions live in D1; the cookie holds a random id.
import { json, fail, randomId, sha256, cookie, UserError, readJson, verifyTurnstile, ipHash, rateLimited, cleanName, cleanText, pick, REGIONS, season, sendMail } from './util.js';
import { accountPage, emailConfirmPage, messagePage } from './account-pages.js';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const LINK_MS = 15 * 60 * 1000;

export async function currentUser(req, env, cookies) {
  const sid = cookies.rb_session;
  if (!sid || sid.length < 20) return null;
  const hash = await sha256(sid);
  const now = Date.now();
  const row = await env.DB.prepare(`SELECT u.*, s.admin_until FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ? AND s.expires_at > ?`)
    .bind(hash, now).first();
  if (!row) return null;
  const admins = (env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  row.sessionHash = hash;
  // The admin account alone isn't enough: the session must also have been unlocked with the admin code.
  row.isAdminAccount = !!row.email && admins.includes(row.email.toLowerCase());
  row.isAdmin = row.isAdminAccount && !!row.admin_until && row.admin_until > now;
  // A device that entered the admin code before stays unlocked, until the admin code changes.
  if (row.isAdminAccount && !row.isAdmin && env.ADMIN_CODE) {
    const dev = cookies.rb_admin_dev;
    if (dev && dev.length >= 20) {
      const d = await env.DB.prepare('SELECT code_check FROM admin_devices WHERE token_hash = ? AND user_id = ?').bind(await sha256(dev), row.id).first();
      if (d && d.code_check === await adminDeviceCheck(dev, env.ADMIN_CODE)) {
        row.isAdmin = true;
        await env.DB.prepare('UPDATE admin_devices SET last_used_at = ? WHERE token_hash = ?').bind(now, await sha256(dev)).run();
      }
    }
  }
  return row;
}

export const ADMIN_DEVICE_MS = 365 * 24 * 60 * 60 * 1000;
export function adminDeviceCheck(token, code) { return sha256('admindev:' + token + ':' + code); }

async function startSession(env, ctx, userId) {
  const sid = randomId(32);
  const now = Date.now();
  await env.DB.prepare('INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(sid), userId, now, now + SESSION_MS).run();
  ctx.setCookies.push(cookie('rb_session', sid, { maxAge: SESSION_MS / 1000, path: ctx.base }));
}

function redirect(location, ctx, extraCookies = []) {
  ctx.setCookies.push(...extraCookies);
  return new Response(null, { status: 302, headers: { location } });
}

function callbackUrl(env, url, provider) {
  return `${url.origin}${env.BASE_PATH}/auth/${provider}/callback`;
}

const PROVIDERS = {
  google: {
    ready: (env) => env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
    authorize: (env, redirectUri, state) => 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account'
    }),
    async profile(env, code, redirectUri) {
      const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
        code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code' }) })).json();
      if (!t.access_token) throw new UserError('Google sign-in failed. Please try again.');
      const u = await (await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${t.access_token}` } })).json();
      if (!u.sub) throw new UserError('Google sign-in failed. Please try again.');
      return { key: 'google_sub', id: u.sub, email: u.email_verified ? String(u.email).toLowerCase() : null, name: u.given_name || u.name || 'Player' };
    }
  },
  discord: {
    ready: (env) => env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET,
    authorize: (env, redirectUri, state) => 'https://discord.com/oauth2/authorize?' + new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', scope: 'identify', state, prompt: 'none'
    }),
    async profile(env, code, redirectUri) {
      // Local tests only (.dev.vars): code "mock.<id>.<username>" stands in for Discord.
      if (env.DISCORD_MOCK && code.startsWith('mock.')) { const [, id, handle] = code.split('.'); return { key: 'discord_id', id, email: null, name: handle, handle }; }
      const t = await (await fetch('https://discord.com/api/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({
        code, client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code' }) })).json();
      if (!t.access_token) throw new UserError('Discord sign-in failed. Please try again.');
      const u = await (await fetch('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${t.access_token}` } })).json();
      if (!u.id) throw new UserError('Discord sign-in failed. Please try again.');
      return { key: 'discord_id', id: u.id, email: null, name: u.global_name || u.username || 'Player', handle: u.username || null };
    }
  }
};

function shortName(name) {
  const n = String(name).replace(/[^\p{L}\p{N}_\-. ]/gu, '').trim().slice(0, 20);
  return n || 'Player';
}

// Display names are unique (ignoring upper/lower case), so nobody can pose as
// another player on rooms, kits or trades.
async function nameTaken(env, name, exceptId = '') {
  return !!(await env.DB.prepare('SELECT 1 FROM users WHERE lower(display_name) = lower(?) AND id != ? LIMIT 1').bind(name, exceptId).first());
}

// A free name for a new account: the suggested one, or it with a number on the end.
async function freeName(env, base) {
  if (!(await nameTaken(env, base))) return base;
  for (let i = 0; i < 20; i++) {
    const n = `${base.slice(0, 15)}${Math.floor(1000 + Math.random() * 9000)}`;
    if (!(await nameTaken(env, n))) return n;
  }
  return `Player${randomId(6)}`.slice(0, 20);
}

// Find or create the user for a provider identity. A verified Google email joins an existing email account.
async function upsertUser(env, p) {
  let u = await env.DB.prepare(`SELECT * FROM users WHERE ${p.key} = ?`).bind(p.id).first();
  if (u) return u;
  if (p.email) {
    u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(p.email).first();
    if (u) {
      await env.DB.prepare(`UPDATE users SET ${p.key} = ? WHERE id = ?`).bind(p.id, u.id).run();
      return u;
    }
  }
  const id = randomId(12);
  await env.DB.prepare(`INSERT INTO users (id, email, ${p.key}, display_name, created_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(id, p.email, p.id, await freeName(env, shortName(p.name)), Date.now()).run();
  return { id };
}

async function sendLoginEmail(env, to, link) {
  await sendMail(env, to, 'Your Blythar Bazaar sign-in link',
    `Use this link to sign in to the Blythar Bazaar room board. It works once and runs out in 15 minutes.\n\n${link}\n\nIf you didn't ask for this, you can ignore this email.`);
}

// Who the visitor is, for the rest of blytharbazaar.com. The market site calls
// GET /rooms/api/me with credentials; only whitelisted fields leave the Worker.
export async function apiMe(env, ctx) {
  const u = ctx.user;
  if (!u) return json({ user: null });
  const verified = await env.DB.prepare(`SELECT COUNT(*) AS n FROM characters WHERE user_id = ? AND status = 'verified' AND season = ?`).bind(u.id, season(env)).first();
  return json({
    user: {
      id: u.id,
      displayName: u.display_name,
      region: u.region,
      discordName: u.discord_name,
      about: u.about,
      isAdmin: !!u.isAdmin,
      verifiedCharacters: verified?.n || 0,
      memberSince: u.created_at,
      avatarUrl: u.avatar_updated ? `${env.BASE_PATH}/api/avatar/${u.id}?v=${u.avatar_updated}` : null,
    },
  });
}

// Per-user JSON data for the rest of the site (watchlist etc). Stored in the
// SHOTS KV namespace under data:<user>:<key> — small blobs, no migration needed.
const DATA_KEYS = { watchlist: 100000, searches: 30000, kits: 200000, craftwatch: 20000, questlog: 100000 };
const dataKvKey = (u, key) => `data:${u.id}:${key}`;
const DATA_WRITES_PER_HOUR = 120;

async function apiDataGet(env, ctx, key) {
  if (!ctx.user) return fail('Sign in first.', 401);
  if (!DATA_KEYS[key]) return fail('Unknown data key.', 404);
  const raw = await env.SHOTS.get(dataKvKey(ctx.user, key));
  return json({ value: raw ? JSON.parse(raw) : null });
}

async function apiDataPut(req, env, ctx, key) {
  if (!ctx.user) return fail('Sign in first.', 401);
  if (!DATA_KEYS[key]) return fail('Unknown data key.', 404);
  const b = await readJson(req);
  const s = JSON.stringify(b.value ?? null);
  if (s.length > DATA_KEYS[key]) throw new UserError('Saved data is too large.', 413);
  // Storage writes have a daily allowance shared by the whole site, so an
  // unchanged save is skipped and each account gets a generous hourly cap.
  if ((await env.SHOTS.get(dataKvKey(ctx.user, key))) === s) return json({ ok: true, unchanged: true });
  if (await rateLimited(env, 'u:' + ctx.user.id, 'datawrite', DATA_WRITES_PER_HOUR, 60 * 60 * 1000)) throw new UserError('Too many saves. Try again in a little while.', 429);
  await env.SHOTS.put(dataKvKey(ctx.user, key), s);
  return json({ ok: true });
}

export async function authRoutes(req, env, ctx, url, path) {
  const m = req.method;
  let p;
  if (path === '/api/me' && m === 'GET') return apiMe(env, ctx);
  if ((p = path.match(/^\/api\/me\/data\/([a-z]+)$/)) && (m === 'GET' || m === 'PUT')) {
    return m === 'GET' ? apiDataGet(env, ctx, p[1]) : apiDataPut(req, env, ctx, p[1]);
  }
  if (path === '/account' && m === 'GET') return accountPage(env, ctx, url);

  if ((p = path.match(/^\/auth\/(google|discord)$/)) && m === 'GET') {
    const prov = PROVIDERS[p[1]];
    if (!prov.ready(env)) return messagePage(env, ctx, 'Not set up yet', `${p[1] === 'google' ? 'Google' : 'Discord'} sign-in isn't set up yet.`, 503);
    const state = randomId(18);
    // "Connect Discord" / "Connect Google" on the account page add that sign-in to the
    // signed-in account instead of signing in, so either one opens the same account later.
    const link = ctx.user && url.searchParams.get('link') === '1' ? '.link' : '';
    return redirect(prov.authorize(env, callbackUrl(env, url, p[1]), state), ctx, [cookie('rb_oauth', `${p[1]}.${state}${link}`, { maxAge: 600, path: ctx.base })]);
  }
  if ((p = path.match(/^\/auth\/(google|discord)\/callback$/)) && m === 'GET') {
    const saved = (req.headers.get('cookie') || '').match(/rb_oauth=([^;]+)/)?.[1];
    ctx.setCookies.push(cookie('rb_oauth', '', { maxAge: 0, path: ctx.base }));
    const state = url.searchParams.get('state');
    const savedVal = saved ? decodeURIComponent(saved) : '';
    const linking = savedVal === `${p[1]}.${state}.link`;
    if (!saved || !state || (savedVal !== `${p[1]}.${state}` && !linking)) return messagePage(env, ctx, 'Sign-in expired', 'That sign-in took too long or came from another tab. Please try again.', 400);
    const code = url.searchParams.get('code');
    if (!code) return redirect(`${ctx.base}/account`, ctx);
    const prof = await PROVIDERS[p[1]].profile(env, code, callbackUrl(env, url, p[1]));
    if (linking && ctx.user) {
      const label = prof.key === 'discord_id' ? 'Discord' : 'Google';
      const owner = await env.DB.prepare(`SELECT id FROM users WHERE ${prof.key} = ?`).bind(prof.id).first();
      if (owner && owner.id !== ctx.user.id) return messagePage(env, ctx, `${label} already in use`, `That ${label} account is already connected to another Blythar Bazaar account. Disconnect it there first.`, 409);
      if (prof.key === 'discord_id') {
        await env.DB.prepare('UPDATE users SET discord_id = ?, discord_name = ? WHERE id = ?').bind(prof.id, prof.handle || null, ctx.user.id).run();
      } else {
        await env.DB.prepare('UPDATE users SET google_sub = ? WHERE id = ?').bind(prof.id, ctx.user.id).run();
        // Keep the Google email for email sign-in too, unless the account has one or another account uses it.
        if (prof.email && !ctx.user.email && !(await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(prof.email).first())) {
          await env.DB.prepare('UPDATE users SET email = ? WHERE id = ?').bind(prof.email, ctx.user.id).run();
        }
      }
      return redirect(`${ctx.base}/account`, ctx);
    }
    const user = await upsertUser(env, prof);
    if (prof.key === 'discord_id') await env.DB.prepare('UPDATE users SET discord_name = ? WHERE id = ?').bind(prof.handle || null, user.id).run();
    await startSession(env, ctx, user.id);
    return redirect(`${ctx.base}/account`, ctx);
  }

  if (path === '/api/auth/email' && m === 'POST') {
    const b = await readJson(req);
    await verifyTurnstile(env, b.turnstile, req);
    const email = String(b.email || '').trim().toLowerCase();
    if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError('Enter a valid email address.');
    const ip = await ipHash(req, env);
    if (await rateLimited(env, ip, 'email', 5, 60 * 60 * 1000)) throw new UserError('Too many sign-in emails from your network. Try again later.', 429);
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_links WHERE email = ? AND created_at > ?').bind(email, Date.now() - 60 * 60 * 1000).first();
    if (recent.n >= 3) throw new UserError('Too many sign-in emails for that address. Try again later.', 429);
    const token = randomId(32);
    const now = Date.now();
    await env.DB.prepare('INSERT INTO login_links (token_hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), email, now, now + LINK_MS).run();
    await sendLoginEmail(env, email, `${url.origin}${ctx.base}/auth/email?token=${token}`);
    return json({ ok: true });
  }
  // The emailed link opens a page with a button, so email scanners that open links can't use them up.
  if (path === '/auth/email' && m === 'GET') return emailConfirmPage(env, ctx, url.searchParams.get('token') || '');
  if (path === '/api/auth/email/verify' && m === 'POST') {
    const b = await readJson(req);
    const now = Date.now();
    const hash = await sha256(String(b.token || ''));
    const r = await env.DB.prepare('UPDATE login_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING email').bind(now, hash, now).first();
    if (!r) throw new UserError('This link has expired or was already used. Ask for a new one.', 410);
    let u = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(r.email).first();
    if (!u) {
      u = { id: randomId(12) };
      await env.DB.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').bind(u.id, r.email, await freeName(env, shortName(r.email.split('@')[0])), now).run();
    }
    await startSession(env, ctx, u.id);
    return json({ ok: true });
  }

  if (path === '/api/auth/logout' && m === 'POST') {
    const sid = (req.headers.get('cookie') || '').match(/rb_session=([^;]+)/)?.[1];
    if (sid) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha256(decodeURIComponent(sid))).run();
    ctx.setCookies.push(cookie('rb_session', '', { maxAge: 0, path: ctx.base }));
    return json({ ok: true });
  }
  if (path === '/api/account/discord/disconnect' && m === 'POST') {
    if (!ctx.user) return fail('Sign in first.', 401);
    if (!ctx.user.email && !ctx.user.google_sub) throw new UserError('Discord is your only way to sign in. Connect Google or email first, or you would be locked out.');
    await env.DB.prepare('UPDATE users SET discord_id = NULL, discord_name = NULL WHERE id = ?').bind(ctx.user.id).run();
    return json({ ok: true });
  }
  if (path === '/api/account' && m === 'POST') {
    if (!ctx.user) return fail('Sign in first.', 401);
    const b = await readJson(req);
    const name = cleanName(b.displayName, 'Display name');
    if (await nameTaken(env, name, ctx.user.id)) throw new UserError('That display name is taken. Pick another one.', 409);
    const region = b.region ? pick(b.region, REGIONS, 'region') : null;
    const about = cleanText(b.about, { max: 200, field: 'About me', allowEmpty: true }) || null;
    await env.DB.prepare('UPDATE users SET display_name = ?, region = ?, about = ? WHERE id = ?').bind(name, region, about, ctx.user.id).run();
    return json({ ok: true });
  }
  if (path === '/api/account/prefs' && m === 'GET') {
    if (!ctx.user) return fail('Sign in first.', 401);
    let prefs = {};
    try { prefs = JSON.parse(ctx.user.email_prefs || '{}') || {}; } catch { prefs = {}; }
    return json({ emailPrefs: prefs, discordWebhookSet: !!ctx.user.discord_webhook });
  }
  if (path === '/api/account/prefs' && m === 'POST') {
    if (!ctx.user) return fail('Sign in first.', 401);
    const b = await readJson(req);
    const p = b.emailPrefs && typeof b.emailPrefs === 'object' ? b.emailPrefs : {};
    // Merge: a form that sends only some switches leaves the others as they were.
    let prefs = {};
    try { prefs = JSON.parse(ctx.user.email_prefs || '{}') || {}; } catch { prefs = {}; }
    for (const k of ['rooms', 'alerts', 'discord']) if (k in p) prefs[k] = p[k] !== false;
    await env.DB.prepare('UPDATE users SET email_prefs = ? WHERE id = ?').bind(JSON.stringify(prefs), ctx.user.id).run();
    return json({ ok: true });
  }
  if (path === '/api/account/webhook' && m === 'POST') {
    if (!ctx.user) return fail('Sign in first.', 401);
    const b = await readJson(req);
    const url = String(b.url || '').trim();
    if (url && !/^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]+/.test(url)) {
      throw new UserError('That does not look like a Discord webhook URL. In Discord: channel settings → Integrations → Webhooks → Copy Webhook URL.');
    }
    await env.DB.prepare('UPDATE users SET discord_webhook = ? WHERE id = ?').bind(url || null, ctx.user.id).run();
    return json({ ok: true });
  }
  if (path === '/api/me/export' && m === 'GET') {
    if (!ctx.user) return fail('Sign in first.', 401);
    const u = ctx.user;
    const [characters, kits, friends, blocks, dms, notifs] = await Promise.all([
      env.DB.prepare('SELECT name, cls, level, status, season, created_at FROM characters WHERE user_id = ?').bind(u.id).all(),
      env.DB.prepare('SELECT name, description, cls, skin, gear_score, cost, tags, created_at FROM published_kits WHERE user_id = ?').bind(u.id).all(),
      env.DB.prepare(`SELECT u2.display_name AS name, f.status, f.created_at FROM friendships f JOIN users u2 ON u2.id = CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END WHERE f.user_id = ? OR f.friend_id = ?`).bind(u.id, u.id, u.id).all(),
      env.DB.prepare('SELECT u.display_name AS name, b.created_at FROM user_blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ?').bind(u.id).all(),
      env.DB.prepare('SELECT from_id, to_id, body, created_at FROM direct_messages WHERE from_id = ? OR to_id = ? ORDER BY id DESC LIMIT 500').bind(u.id, u.id).all(),
      env.DB.prepare('SELECT kind, text, link, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 500').bind(u.id).all()
    ]);
    // Account data blobs the market site saved (watchlist, searches, kits).
    const data = {};
    try {
      const keys = await env.SHOTS.list({ prefix: `data:${u.id}:` });
      for (const k of (keys.keys || []).slice(0, 20)) {
        const raw = await env.SHOTS.get(k.name);
        if (raw) data[k.name.slice(`data:${u.id}:`.length)] = JSON.parse(raw);
      }
    } catch { /* KV list failed — export what we have */ }
    return json({
      exportedAt: Date.now(),
      account: { id: u.id, displayName: u.display_name, email: u.email, region: u.region, about: u.about, discordName: u.discord_name, memberSince: u.created_at },
      characters: characters.results || [], publishedKits: kits.results || [],
      friends: friends.results || [], blocked: blocks.results || [],
      directMessages: dms.results || [], notifications: notifs.results || [], siteData: data
    });
  }
  if (path === '/api/me' && m === 'DELETE') {
    if (!ctx.user) return fail('Sign in first.', 401);
    const u = ctx.user;
    const uid = u.id;
    // Everything tied to the account goes; content they posted keeps no link to them.
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid).run();
    if (u.email) await env.DB.prepare('DELETE FROM login_links WHERE email = ?').bind(u.email).run();
    await env.DB.prepare('DELETE FROM user_blocks WHERE user_id = ? OR blocked_id = ?').bind(uid, uid).run();
    await env.DB.prepare('DELETE FROM friendships WHERE user_id = ? OR friend_id = ?').bind(uid, uid).run();
    await env.DB.prepare('DELETE FROM direct_messages WHERE from_id = ? OR to_id = ?').bind(uid, uid).run();
    await env.DB.prepare('DELETE FROM notifications WHERE user_id = ?').bind(uid).run();
    await env.DB.prepare('DELETE FROM profile_comments WHERE author_user_id = ? OR profile_user_id = ?').bind(uid, uid).run();
    await env.DB.prepare('DELETE FROM ratings WHERE rater_user_id = ? OR target_user_id = ?').bind(uid, uid).run();
    await env.DB.prepare('DELETE FROM kit_likes WHERE user_id = ? OR kit_id IN (SELECT id FROM published_kits WHERE user_id = ?)').bind(uid, uid).run();
    await env.DB.prepare('DELETE FROM published_kits WHERE user_id = ?').bind(uid).run();
    await env.DB.prepare('DELETE FROM characters WHERE user_id = ?').bind(uid).run();
    await env.DB.prepare('DELETE FROM profile_reactions WHERE reactor_user_id = ? OR profile_user_id = ?').bind(uid, uid).run();
    await env.DB.prepare('DELETE FROM bulletin_reactions WHERE reactor_user_id = ?').bind(uid).run();
    await env.DB.prepare('DELETE FROM discord_link_codes WHERE user_id = ?').bind(uid).run();
    await env.DB.prepare('DELETE FROM admin_devices WHERE user_id = ?').bind(uid).run();
    // Map pin categories they own go with their pins and invites; they leave other people's.
    await env.DB.prepare('DELETE FROM map_pins WHERE category_id IN (SELECT id FROM pin_categories WHERE owner_id = ?)').bind(uid).run();
    await env.DB.prepare('DELETE FROM pin_category_members WHERE user_id = ? OR category_id IN (SELECT id FROM pin_categories WHERE owner_id = ?)').bind(uid, uid).run();
    await env.DB.prepare('DELETE FROM pin_categories WHERE owner_id = ?').bind(uid).run();
    await env.DB.prepare('UPDATE seats SET user_id = NULL WHERE user_id = ?').bind(uid).run();
    try { await env.SHOTS.delete(`avatar:${uid}`); } catch { /* ignore */ }
    try {
      const keys = await env.SHOTS.list({ prefix: `data:${uid}:` });
      for (const k of keys.keys || []) await env.SHOTS.delete(k.name);
    } catch { /* ignore */ }
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(uid).run();
    ctx.setCookies.push(cookie('rb_session', '', { maxAge: 0, path: ctx.base }));
    return json({ ok: true });
  }
  return null;
}

export { PROVIDERS };
