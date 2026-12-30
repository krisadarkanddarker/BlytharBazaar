// Shared helpers for the room board Worker.

export const ROOM_TTL_MS = 3 * 60 * 60 * 1000; // posts hide after 3 hours unless bumped
export const SEAT_PENDING_MS = 60 * 1000; // time the host has to tick a new player before they are dropped
export const MODES = ['Expedition', 'Skirmish'];
// Room type within each mode. Stored in the rooms.team column.
export const TYPES = { Expedition: ['Normal', 'High Roller'], Skirmish: ['Squire Royale', 'Arena'] };
const EXPEDITION_MAPS = ['Random', 'Forgotten Castle', 'Ashen Range', 'Blue Maelstrom', 'Frost Mountain'];
export const MAPS = {
  Normal: EXPEDITION_MAPS,
  'High Roller': EXPEDITION_MAPS,
  'Squire Royale': EXPEDITION_MAPS,
  Arena: ['Random', 'Bridge', 'Cave Pit Hall', 'Cave Swamp', 'Destroyed Tower', 'Dividing Hill', 'Doom Cage', 'Goblin Bandits',
    'Guard Posts', 'Hidden Altar', 'Obelisk', 'Square A', 'Stone Graves A', 'Treasure Room', 'Vault']
};
export const RARITIES = ['Poor', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Unique', 'Artifact'];
export const PARTY_MIN = 2, PARTY_MAX = 21;
// Arena settings: [key, label, min, max]
export const ARENA_SETTINGS = [
  ['winsToWin', 'Wins to win', 1, 10],
  ['rounds', 'Rounds', 1, 10],
  ['roundResult', 'Round result time (seconds)', 5, 60],
  ['firstIntermission', 'First intermission (seconds)', 5, 120],
  ['intermission', 'Intermission (seconds)', 5, 120]
];
export const REGIONS = ['NA East', 'NA West', 'EU West', 'EU Central', 'Asia', 'Oceania', 'South America'];
export const LANGS = ['English', 'Spanish', 'Portuguese', 'German', 'French', 'Russian', 'Korean', 'Japanese', 'Chinese', 'Other'];

// Current game season. Verified characters only count while their season
// matches this; bump SEASON in wrangler.toml when a new season starts and
// everyone re-verifies. Patch notes announce the new season.
export const season = (env) => Math.max(1, parseInt(env.SEASON || '11', 10) || 11);

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

export const fail = (message, status = 400, extra) => json({ ...(extra || {}), error: message }, status);

export function randomId(bytes = 18) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    // One badly encoded cookie (from any script on the domain) must not take
    // the whole room board down for that browser: keep it raw instead.
    const raw = part.slice(i + 1).trim();
    let v = raw;
    try { v = decodeURIComponent(raw); } catch { /* keep raw */ }
    out[part.slice(0, i).trim()] = v;
  }
  return out;
}

export function cookie(name, value, { maxAge, path = '/rooms', httpOnly = true } = {}) {
  let c = `${name}=${encodeURIComponent(value)}; Path=${path}; SameSite=Lax; Secure`;
  if (httpOnly) c += '; HttpOnly';
  if (maxAge !== undefined) c += `; Max-Age=${maxAge}`;
  return c;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LINKISH = /(https?:\/\/|www\.|discord\.gg|\.(com|net|org|gg|io|xyz|ru|tk|ly|me|co)\b)/i;
// Short starter list; extend as needed. Matched as whole words, case-insensitive.
const BLOCKED_WORDS = ['nigger', 'nigga', 'faggot', 'retard', 'kys'];
const BLOCKED_RE = new RegExp(`\\b(${BLOCKED_WORDS.join('|')})\\b`, 'i');

export function cleanText(value, { max, field, allowEmpty = false }) {
  const v = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!v && !allowEmpty) throw new UserError(`${field} is required.`);
  if (v.length > max) throw new UserError(`${field} can be at most ${max} characters.`);
  if (LINKISH.test(v)) throw new UserError(`${field} can't contain links.`);
  if (BLOCKED_RE.test(v)) throw new UserError(`${field} has a word that isn't allowed.`);
  return v;
}

export function cleanName(value, field = 'Name') {
  const v = cleanText(value, { max: 20, field });
  if (!/^[\p{L}\p{N}_\-. ]+$/u.test(v)) throw new UserError(`${field} can only use letters, numbers, spaces, dots, dashes and underscores.`);
  return v;
}

export function cleanCode(value) {
  const v = String(value ?? '').toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z0-9]{4,16}$/.test(v)) throw new UserError('Room code should be 4 to 16 letters or numbers.');
  return v;
}

export function pick(value, list, field) {
  if (!list.includes(value)) throw new UserError(`Pick a ${field}.`);
  return value;
}

export function int(value, min, max, field) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new UserError(`${field} should be a whole number from ${min} to ${max}.`);
  return n;
}

export class UserError extends Error {
  constructor(message, status = 400, extra) { super(message); this.status = status; this.extra = extra; }
}

export async function ipHash(req, env) {
  const ip = req.headers.get('cf-connecting-ip') || '0.0.0.0';
  return (await sha256(`${env.IP_SALT || 'rooms'}:${ip}`)).slice(0, 32);
}

// Per-IP rate limit kept in D1. Returns true when the limit is hit.
// Rate-limit rows are only looked at for a day at most; older ones can go.
export async function pruneHits(env, now = Date.now()) {
  return env.DB.prepare('DELETE FROM hits WHERE at < ?').bind(now - 3 * 24 * 60 * 60 * 1000).run();
}

export async function rateLimited(env, ip, kind, max, windowMs) {
  const now = Date.now();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM hits WHERE ip_hash = ? AND kind = ? AND at > ?').bind(ip, kind, now - windowMs).first();
  if ((row?.n || 0) >= max) return true;
  await env.DB.prepare('INSERT INTO hits (ip_hash, kind, at) VALUES (?, ?, ?)').bind(ip, kind, now).run();
  return false;
}

export async function verifyTurnstile(env, token, req) {
  if (env.SKIP_TURNSTILE === '1') return true; // local tests only, set in .dev.vars
  if (!env.TURNSTILE_SECRET) throw new UserError('Bot check is not set up yet.', 503);
  if (!token) throw new UserError('Please complete the bot check.');
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET);
  body.append('response', token);
  const ip = req.headers.get('cf-connecting-ip');
  if (ip) body.append('remoteip', ip);
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const data = await r.json().catch(() => ({}));
  if (!data.success) throw new UserError('Bot check failed. Please try again.');
  return true;
}

export async function readJson(req) {
  if (!(req.headers.get('content-type') || '').includes('application/json')) throw new UserError('Expected JSON.');
  const text = await req.text();
  if (text.length > 20000) throw new UserError('Request too large.', 413);
  try { return JSON.parse(text || '{}'); } catch { throw new UserError('Bad JSON.'); }
}

// Transactional email through Resend. Used for sign-in links and room reminders.
export async function sendMail(env, to, subject, text) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new UserError('Email is not set up yet.', 503);
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text })
  });
  if (!r.ok) { console.error('email send failed', r.status, await r.text()); throw new UserError("Couldn't send the email. Please try again later.", 502); }
}

// In-app notification row (bell on the rooms pages).
export async function notify(env, userId, kind, text, link) {
  if (!userId) return;
  try {
    await env.DB.prepare('INSERT INTO notifications (user_id, kind, text, link, created_at) VALUES (?,?,?,?,?)')
      .bind(userId, kind, text, link || null, Date.now()).run();
  } catch (e) { console.error('notify failed', e); }
}

// Email preferences live in users.email_prefs as JSON; everything defaults on.
export function emailPref(prefsJson, key) {
  try { return JSON.parse(prefsJson || '{}')[key] !== false; } catch { return true; }
}

// Optional per-user Discord webhook for seat/room events. Only Discord's own
// webhook URLs are accepted so this can't be pointed at arbitrary hosts.
export async function discordPing(env, userId, content) {
  if (!userId) return;
  try {
    const u = await env.DB.prepare('SELECT discord_webhook FROM users WHERE id = ?').bind(userId).first();
    const url = u?.discord_webhook;
    if (!url || !/^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\//.test(url)) return;
    await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: content.slice(0, 1900) }) });
  } catch (e) { console.error('discord ping failed', e); }
}

// Check an upload's first bytes rather than trusting its name or type.
export function imageType(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return null;
}

// Sniff a video container well enough to store it safely for admin review.
export function videoType(bytes) {
  // MP4/MOV: "ftyp" box at offset 4
  if (bytes.length > 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'video/mp4';
  // WebM/MKV: EBML header
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/webm';
  return null;
}

// Basic CSRF guard for state-changing requests: same-origin only.
export function sameOrigin(req, env) {
  const origin = req.headers.get('origin');
  if (!origin) return true; // non-browser clients
  const self = new URL(req.url).origin;
  return origin === self || origin === env.SITE_URL;
}
