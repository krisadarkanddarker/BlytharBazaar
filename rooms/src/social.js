// Social features: star ratings, profile comments, user reports with
// evidence, avatars, the verified-names list for the trade chat feed, and
// the "rooms you can review" feed for the rating popup.
import {
  json, fail, randomId, UserError, readJson, cleanText, cleanName, sha256,
  ipHash, rateLimited, imageType, videoType, season
} from './util.js';

const REPORT_TYPES = ['Harassment', 'Cheating or exploits', 'Spam', 'Inappropriate content', 'Room disruption', 'Other'];
const MAX_EVIDENCE = 4;
const MAX_EVIDENCE_FILE = 15 * 1024 * 1024; // KV value limit is 25 MiB; stay well under
const MAX_AVATAR = 2 * 1024 * 1024;
const EVIDENCE_REPORTS_PER_DAY = 5; // reports with files, per account
const REVIEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function needUser(ctx) { if (!ctx.user) throw new UserError('Sign in first.', 401); }
function needAdmin(ctx) { if (!ctx.user || !ctx.user.isAdmin) throw new UserError('Not found.', 404); }

const avatarUrl = (env, u) => (u.avatar_updated ? `${env.BASE_PATH}/api/avatar/${u.id}?v=${u.avatar_updated}` : null);

// People hidden from a viewer on a profile: blocked by the viewer or the
// profile owner, plus anyone who blocked the viewer.
async function hiddenAuthors(env, viewerId, ownerId) {
  const ids = [...new Set([viewerId, ownerId].filter(Boolean))];
  if (!ids.length) return new Set();
  const { results } = await env.DB.prepare(`SELECT blocked_id AS id FROM user_blocks WHERE user_id IN (${ids.map(() => '?').join(',')})
    UNION SELECT user_id AS id FROM user_blocks WHERE blocked_id IN (${ids.map(() => '?').join(',')})`).bind(...ids, ...ids).all();
  return new Set(results.map((r) => r.id));
}

async function isBlocked(env, a, b) {
  const r = await env.DB.prepare(`SELECT 1 FROM user_blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?) LIMIT 1`).bind(a, b, b, a).first();
  return !!r;
}

// ---- Participants -------------------------------------------------------
// Everyone with an account who was in a room: the host plus confirmed seats.
async function participants(env, roomId) {
  const room = await env.DB.prepare('SELECT host_user_id, host_name FROM rooms WHERE id = ?').bind(roomId).first();
  const { results } = await env.DB.prepare(`SELECT user_id, name FROM seats WHERE room_id = ? AND user_id IS NOT NULL AND status IN ('in','confirmed')`).bind(roomId).all();
  const out = [];
  if (room?.host_user_id) out.push({ userId: room.host_user_id, name: room.host_name, isHost: true });
  for (const s of results) out.push({ userId: s.user_id, name: s.name, isHost: false });
  return out;
}

// ---- Ratings ------------------------------------------------------------

// Rooms the signed-in user can still review: ended in the last 7 days, with
// the other account-holding participants and whether each was already rated.
async function apiMyReviews(env, ctx) {
  needUser(ctx);
  const now = Date.now();
  const { results: rooms } = await env.DB.prepare(`SELECT id, name, mode, team, map, host_name, host_user_id, closed, expires_at, created_at
    FROM rooms WHERE (closed = 1 OR expires_at <= ?) AND created_at > ? ORDER BY created_at DESC LIMIT 15`)
    .bind(now, now - REVIEW_WINDOW_MS).all();
  const mine = [];
  for (const r of rooms) {
    const parts = await participants(env, r.id);
    if (!parts.some((p) => p.userId === ctx.user.id)) continue;
    const seen = new Set();
    const others = parts.filter((p) => p.userId && p.userId !== ctx.user.id && !seen.has(p.userId) && seen.add(p.userId));
    if (!others.length) continue;
    const { results: rated } = await env.DB.prepare(`SELECT target_user_id FROM ratings WHERE room_id = ? AND rater_user_id = ?`).bind(r.id, ctx.user.id).all();
    const done = new Set(rated.map((x) => x.target_user_id));
    mine.push({
      roomId: r.id, name: r.name || `${r.team} · ${r.map}`, mode: r.mode, type: r.team, map: r.map,
      endedAt: r.closed ? now : r.expires_at,
      participants: others.map((p) => ({ userId: p.userId, name: p.name, isHost: p.isHost, rated: done.has(p.userId) }))
    });
  }
  return json({ rooms: mine });
}

async function apiRate(req, env, ctx, roomId) {
  needUser(ctx);
  const b = await readJson(req);
  const targetUserId = String(b.targetUserId || '');
  const stars = Number(b.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new UserError('Pick a star rating from 1 to 5.');
  const feedback = cleanText(b.feedback, { max: 300, field: 'Feedback', allowEmpty: true }) || null;
  const now = Date.now();
  const room = await env.DB.prepare('SELECT id, closed, expires_at FROM rooms WHERE id = ?').bind(roomId).first();
  if (!room || (!room.closed && room.expires_at > now)) throw new UserError('You can review a room once it has ended.', 409);
  const parts = await participants(env, roomId);
  const target = parts.find((p) => p.userId === targetUserId);
  if (!target) throw new UserError('That player was not in this room.', 404);
  if (target.userId === ctx.user.id) throw new UserError("You can't rate yourself.");
  if (!parts.some((p) => p.userId === ctx.user.id)) throw new UserError('Only players in this room can review it.', 403);
  await env.DB.prepare(`INSERT INTO ratings (room_id, rater_user_id, target_user_id, target_name, stars, feedback, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(room_id, rater_user_id, target_user_id) DO UPDATE SET stars = excluded.stars, feedback = excluded.feedback, target_name = excluded.target_name, updated_at = excluded.updated_at`)
    .bind(roomId, ctx.user.id, target.userId, target.name, stars, feedback, now, now).run();
  return json({ ok: true });
}

async function apiUserRatings(env, ctx, userId) {
  const hidden = await hiddenAuthors(env, ctx.user?.id, userId);
  const [agg, hist] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n, AVG(stars) AS avg FROM ratings WHERE target_user_id = ?').bind(userId).first(),
    env.DB.prepare(`SELECT r.stars, r.feedback, r.created_at, r.rater_user_id, coalesce(u.display_name, 'Player') AS from_name
      FROM ratings r LEFT JOIN users u ON u.id = r.rater_user_id WHERE r.target_user_id = ? ORDER BY r.created_at DESC LIMIT 50`).bind(userId).all()
  ]);
  return json({
    avg: agg?.n ? Math.round(agg.avg * 10) / 10 : null,
    count: agg?.n || 0,
    history: (hist.results || []).filter((r) => !hidden.has(r.rater_user_id)).map((r) => ({ stars: r.stars, feedback: r.feedback, from: r.from_name, at: r.created_at }))
  });
}

// ---- Profile comments ---------------------------------------------------

async function apiCommentsGet(env, ctx, userId) {
  const sNow = season(env);
  const hidden = await hiddenAuthors(env, ctx.user?.id, userId);
  const { results } = await env.DB.prepare(`SELECT c.id, c.author_user_id, c.author_name, c.body, c.created_at, u.avatar_updated,
      EXISTS(SELECT 1 FROM characters ch WHERE ch.user_id = c.author_user_id AND ch.status = 'verified' AND ch.season = ?) AS verified
    FROM profile_comments c LEFT JOIN users u ON u.id = c.author_user_id
    WHERE c.profile_user_id = ? ORDER BY c.id DESC LIMIT 50`).bind(sNow, userId).all();
  return json({
    comments: results.filter((c) => !hidden.has(c.author_user_id)).map((c) => ({
      id: c.id, author: c.author_name, authorId: c.author_user_id, verified: !!c.verified, body: c.body, at: c.created_at,
      avatar: c.avatar_updated ? `${env.BASE_PATH}/api/avatar/${c.author_user_id}?v=${c.avatar_updated}` : null,
      mine: ctx.user?.id === c.author_user_id
    }))
  });
}

async function apiCommentsPost(req, env, ctx, userId) {
  needUser(ctx);
  if (ctx.user.id === userId) throw new UserError("You can't comment on your own profile.");
  const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first();
  if (!target) throw new UserError('Profile not found.', 404);
  if (await isBlocked(env, ctx.user.id, userId)) throw new UserError("You can't comment on this profile.");
  const b = await readJson(req);
  const body = cleanText(b.body, { max: 500, field: 'Comment' });
  const ip = await ipHash(req, env);
  if (await rateLimited(env, ip, 'comment', 30, 60 * 60 * 1000)) throw new UserError('Slow down a little before posting more comments.', 429);
  const r = await env.DB.prepare('INSERT INTO profile_comments (profile_user_id, author_user_id, author_name, body, created_at) VALUES (?,?,?,?,?)')
    .bind(userId, ctx.user.id, ctx.user.display_name || 'Player', body, Date.now()).run();
  return json({ ok: true, id: r.meta.last_row_id }, 201);
}

async function apiCommentDelete(env, ctx, commentId) {
  const c = await env.DB.prepare('SELECT author_user_id FROM profile_comments WHERE id = ?').bind(commentId).first();
  if (!c) return fail('Comment not found.', 404);
  if (c.author_user_id !== ctx.user?.id && !ctx.user?.isAdmin) throw new UserError('Not found.', 404);
  await env.DB.prepare('DELETE FROM profile_comments WHERE id = ?').bind(commentId).run();
  return json({ ok: true });
}

// ---- Profile reactions ---------------------------------------------------
// Discord-style reactions on the whole profile. One reaction per emoji per
// user; clicking again removes it.

const REACTION_EMOJIS = ['👍', '❤️', '🔥', '💀', '⚔️', '😂', '😮', '🎉'];

async function apiReactionsGet(env, ctx, userId) {
  const { results } = await env.DB.prepare(`SELECT emoji, COUNT(*) AS n, SUM(reactor_user_id = ?) AS mine
    FROM profile_reactions WHERE profile_user_id = ? GROUP BY emoji`).bind(ctx.user?.id || '', userId).all();
  const byEmoji = new Map((results || []).map((r) => [r.emoji, r]));
  return json({
    reactions: REACTION_EMOJIS.map((emoji) => ({ emoji, count: byEmoji.get(emoji)?.n || 0, mine: !!byEmoji.get(emoji)?.mine }))
  });
}

async function apiReactionsToggle(req, env, ctx, userId) {
  needUser(ctx);
  const ip = await ipHash(req, env);
  if (await rateLimited(env, ip, 'pfreaction', 300, 60 * 60 * 1000)) throw new UserError('Slow down a little.', 429);
  if (ctx.user.id === userId) throw new UserError("You can't react to your own profile.");
  const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first();
  if (!target) throw new UserError('Profile not found.', 404);
  if (await isBlocked(env, ctx.user.id, userId)) throw new UserError("You can't react to this profile.");
  const b = await readJson(req);
  const emoji = String(b.emoji || '');
  if (!REACTION_EMOJIS.includes(emoji)) throw new UserError('Pick a reaction.');
  const existing = await env.DB.prepare('SELECT 1 FROM profile_reactions WHERE profile_user_id = ? AND reactor_user_id = ? AND emoji = ?').bind(userId, ctx.user.id, emoji).first();
  if (existing) {
    await env.DB.prepare('DELETE FROM profile_reactions WHERE profile_user_id = ? AND reactor_user_id = ? AND emoji = ?').bind(userId, ctx.user.id, emoji).run();
    return json({ ok: true, added: false });
  }
  await env.DB.prepare('INSERT OR IGNORE INTO profile_reactions (profile_user_id, reactor_user_id, emoji, created_at) VALUES (?,?,?,?)')
    .bind(userId, ctx.user.id, emoji, Date.now()).run();
  return json({ ok: true, added: true });
}

// ---- Bulletin post reactions ---------------------------------------------
// Same emoji set as profile reactions, keyed by the bulletin post's key
// (bulletin title, release slug, or 'dc-' + discord id).

const BULLETIN_KEY_MAX = 200;

function cleanPostKey(v) {
  const s = String(v || '').trim().slice(0, BULLETIN_KEY_MAX);
  if (!s || /[\u0000-\u001f]/.test(s)) return null;
  return s;
}

async function bulletinReactionsFor(env, userId, keys) {
  if (!keys.length) return {};
  const ph = keys.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT post_key, emoji, COUNT(*) AS n, SUM(reactor_user_id = ?) AS mine
    FROM bulletin_reactions WHERE post_key IN (${ph}) GROUP BY post_key, emoji`).bind(userId || '', ...keys).all();
  const byPost = new Map();
  for (const r of results || []) {
    if (!byPost.has(r.post_key)) byPost.set(r.post_key, new Map());
    byPost.get(r.post_key).set(r.emoji, r);
  }
  const out = {};
  for (const k of keys) {
    const m = byPost.get(k) || new Map();
    out[k] = REACTION_EMOJIS.map((emoji) => ({ emoji, count: m.get(emoji)?.n || 0, mine: !!m.get(emoji)?.mine }));
  }
  return out;
}

async function apiBulletinReactionsGet(env, ctx, url) {
  let keys;
  try { keys = JSON.parse(url.searchParams.get('keys') || '[]'); } catch { keys = []; }
  if (!Array.isArray(keys)) keys = [];
  keys = [...new Set(keys.map(cleanPostKey).filter(Boolean))].slice(0, 50);
  return json({ reactions: await bulletinReactionsFor(env, ctx.user?.id || '', keys) });
}

async function apiBulletinReactionsToggle(req, env, ctx) {
  needUser(ctx);
  const ip = await ipHash(req, env);
  if (await rateLimited(env, ip, 'bulreaction', 300, 60 * 60 * 1000)) throw new UserError('Slow down a little.', 429);
  const b = await readJson(req);
  const key = cleanPostKey(b.key);
  const emoji = String(b.emoji || '');
  if (!key) throw new UserError('Invalid post.');
  if (!REACTION_EMOJIS.includes(emoji)) throw new UserError('Pick a reaction.');
  const existing = await env.DB.prepare('SELECT 1 FROM bulletin_reactions WHERE post_key = ? AND reactor_user_id = ? AND emoji = ?').bind(key, ctx.user.id, emoji).first();
  if (existing) {
    await env.DB.prepare('DELETE FROM bulletin_reactions WHERE post_key = ? AND reactor_user_id = ? AND emoji = ?').bind(key, ctx.user.id, emoji).run();
    return json({ ok: true, added: false });
  }
  await env.DB.prepare('INSERT OR IGNORE INTO bulletin_reactions (post_key, reactor_user_id, emoji, created_at) VALUES (?,?,?,?)')
    .bind(key, ctx.user.id, emoji, Date.now()).run();
  return json({ ok: true, added: true });
}

// ---- Reports ------------------------------------------------------------

// One endpoint for typed reports: room reports also feed the hide counter,
// user reports land in the admin queue. Evidence files go to KV.
async function apiReport(req, env, ctx) {
  const ip = await ipHash(req, env);
  if (await rateLimited(env, ip, 'report', 20, 60 * 60 * 1000)) throw new UserError('Too many reports. Try again later.', 429);
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_EVIDENCE * MAX_EVIDENCE_FILE + 256 * 1024) throw new UserError('That is too much evidence. Each file can be up to 15 MB.', 413);
  // Evidence files are stored for admins, so only signed-in players can attach
  // them, and only a few reports with files per account per day. Guests can
  // still send a written report. A guest body this big can only be files, so
  // refuse it before reading it.
  if (!ctx.user && len > 256 * 1024) throw new UserError('Sign in to attach evidence files. You can still send the report without them.', 401);
  let form;
  try { form = await req.formData(); } catch { throw new UserError('Upload failed. Please try again.'); }
  const type = String(form.get('type') || '');
  if (!REPORT_TYPES.includes(type)) throw new UserError('Pick a report type.');
  const details = cleanText(form.get('details'), { max: 1000, field: 'Details', allowEmpty: true }) || null;
  let link = String(form.get('link') || '').trim() || null;
  if (link) {
    if (link.length > 300 || !/^https?:\/\/[^\s]+$/i.test(link)) throw new UserError('The link should start with http:// or https://.');
  }
  const roomId = String(form.get('roomId') || '') || null;
  const targetName = cleanText(form.get('targetName'), { max: 40, field: 'Name', allowEmpty: true }) || null;
  const files = form.getAll('evidence').filter((f) => f && typeof f !== 'string');
  if (files.length > MAX_EVIDENCE) throw new UserError(`Up to ${MAX_EVIDENCE} evidence files.`);
  if (files.length) {
    if (!ctx.user) throw new UserError('Sign in to attach evidence files. You can still send the report without them.', 401);
    if (await rateLimited(env, 'u:' + ctx.user.id, 'evidence', EVIDENCE_REPORTS_PER_DAY, 24 * 60 * 60 * 1000)) {
      throw new UserError(`You can attach evidence to ${EVIDENCE_REPORTS_PER_DAY} reports a day. Send this one without files, or try again tomorrow.`, 429);
    }
  }

  const id = randomId(12);
  const evidence = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.size > MAX_EVIDENCE_FILE || f.size === 0) throw new UserError('Each evidence file must be between 1 byte and 15 MB.');
    const buf = new Uint8Array(await f.arrayBuffer());
    const mime = imageType(buf) || videoType(buf);
    if (!mime) throw new UserError('Evidence must be a PNG, JPEG, WEBP image or MP4/WebM video.');
    const key = `ev:${id}:${i}`;
    await env.SHOTS.put(key, buf, { metadata: { type: mime, name: String(f.name || `evidence-${i + 1}`).slice(0, 80) } });
    evidence.push({ key, kind: mime.startsWith('image/') ? 'image' : 'video', name: String(f.name || `evidence-${i + 1}`).slice(0, 80) });
  }

  // If the report is about a room listing, keep the old behavior too: one per
  // network, and 3 reports hide the post.
  if (roomId) {
    const room = await env.DB.prepare('SELECT id FROM rooms WHERE id = ? AND closed = 0').bind(roomId).first();
    if (room) {
      const r = await env.DB.prepare('INSERT OR IGNORE INTO reports (room_id, guest, created_at) VALUES (?, ?, ?)').bind(roomId, 'ip:' + ip, Date.now()).run();
      if (r.meta.changes) await env.DB.prepare('UPDATE rooms SET reports = reports + 1 WHERE id = ?').bind(roomId).run();
    }
  }

  let targetUserId = null;
  const directTarget = String(form.get('targetUserId') || '');
  if (directTarget) {
    const t = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(directTarget).first();
    targetUserId = t?.id || null;
  }
  if (!targetUserId && targetName) {
    const t = await env.DB.prepare(`SELECT user_id FROM users u WHERE EXISTS(SELECT 1 FROM characters c WHERE c.user_id = u.id AND lower(c.name) = lower(?)) LIMIT 1`).bind(targetName).first();
    targetUserId = t?.user_id || null;
  }
  await env.DB.prepare(`INSERT INTO user_reports (id, reporter_user_id, reporter_guest, reporter_name, target_user_id, target_name, room_id, type, details, link, evidence, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, ctx.user?.id || null, ctx.user ? null : ctx.guest, ctx.user?.display_name || null, targetUserId, targetName, roomId, type, details, link, JSON.stringify(evidence), Date.now()).run();
  return json({ ok: true, id }, 201);
}

async function apiAdminReportsGet(env, ctx) {
  needAdmin(ctx);
  const { results } = await env.DB.prepare(`SELECT r.*, coalesce(u.display_name, r.reporter_name, 'Guest') AS reporter
    FROM user_reports r LEFT JOIN users u ON u.id = r.reporter_user_id
    WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 100`).all();
  return json({
    reports: results.map((r) => ({
      id: r.id, type: r.type, details: r.details, link: r.link, targetName: r.target_name, targetUserId: r.target_user_id,
      roomId: r.room_id, reporter: r.reporter, createdAt: r.created_at,
      evidence: JSON.parse(r.evidence || '[]').map((e, i) => ({ ...e, n: i + 1 }))
    }))
  });
}

async function apiAdminReportAction(env, ctx, id, action) {
  needAdmin(ctx);
  if (!['actioned', 'dismissed'].includes(action)) return fail('Unknown action.', 404);
  const r = await env.DB.prepare(`UPDATE user_reports SET status = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ? AND status = 'open'`).bind(action, Date.now(), ctx.user.id, id).run();
  if (!r.meta.changes) return fail('Report not found or already reviewed.', 404);
  return json({ ok: true });
}

async function apiAdminEvidence(env, ctx, id, n) {
  needAdmin(ctx);
  const rep = await env.DB.prepare('SELECT evidence FROM user_reports WHERE id = ?').bind(id).first();
  if (!rep) return fail('Not found.', 404);
  const ev = (JSON.parse(rep.evidence || '[]'))[Number(n)];
  if (!ev) return fail('Not found.', 404);
  const { value, metadata } = await env.SHOTS.getWithMetadata(ev.key, { type: 'arrayBuffer' });
  if (!value) return fail('Evidence file is gone.', 404);
  return new Response(value, { headers: { 'content-type': metadata?.type || 'application/octet-stream', 'cache-control': 'private, no-store', 'content-disposition': 'inline' } });
}

// ---- Avatar -------------------------------------------------------------

async function apiAvatarUpload(req, env, ctx) {
  needUser(ctx);
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_AVATAR + 64 * 1024) throw new UserError('The image is over 2 MB.', 413);
  let form;
  try { form = await req.formData(); } catch { throw new UserError('Upload failed. Please try again.'); }
  const file = form.get('file');
  if (!file || typeof file === 'string') throw new UserError('Add an image.');
  if (file.size > MAX_AVATAR) throw new UserError('The image is over 2 MB.', 413);
  const buf = new Uint8Array(await file.arrayBuffer());
  const type = imageType(buf);
  if (!type) throw new UserError('The avatar must be a PNG, JPEG or WEBP image.');
  const now = Date.now();
  await env.SHOTS.put(`avatar:${ctx.user.id}`, buf, { metadata: { type } });
  await env.DB.prepare('UPDATE users SET avatar_updated = ? WHERE id = ?').bind(now, ctx.user.id).run();
  return json({ ok: true, avatar: `${env.BASE_PATH}/api/avatar/${ctx.user.id}?v=${now}` });
}

async function apiAvatarDelete(env, ctx) {
  needUser(ctx);
  await env.SHOTS.delete(`avatar:${ctx.user.id}`);
  await env.DB.prepare('UPDATE users SET avatar_updated = NULL WHERE id = ?').bind(ctx.user.id).run();
  return json({ ok: true });
}

async function apiAvatarGet(env, ctx, userId) {
  const { value, metadata } = await env.SHOTS.getWithMetadata(`avatar:${userId}`, { type: 'arrayBuffer' });
  if (!value) return fail('Not found.', 404);
  return new Response(value, { headers: { 'content-type': metadata?.type || 'application/octet-stream', 'cache-control': 'public, max-age=3600' } });
}

// ---- Verified names (for the market trade-chat feed) ---------------------

async function apiVerifiedNames(env, ctx) {
  const sNow = season(env);
  const { results } = await env.DB.prepare(`SELECT name, user_id FROM characters WHERE status = 'verified' AND season = ? ORDER BY lower(name) LIMIT 5000`).bind(sNow).all();
  const names = [...new Set(results.map((r) => r.name))];
  // First account to verify a name owns the profile link for it.
  const users = {};
  for (const r of results) { const k = r.name.toLowerCase(); if (!users[k]) users[k] = r.user_id; }
  return json({ names, users }, 200, { 'cache-control': 'public, max-age=300' });
}

// ---- Router -------------------------------------------------------------

export async function socialRoutes(req, env, ctx, url, path) {
  const m = req.method;
  let p;
  if (path === '/api/me/reviews' && m === 'GET') return apiMyReviews(env, ctx);
  if ((p = path.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)\/reviews$/)) && m === 'POST') return apiRate(req, env, ctx, p[1]);
  if ((p = path.match(/^\/api\/users\/([A-Za-z0-9_-]+)\/ratings$/)) && m === 'GET') return apiUserRatings(env, ctx, p[1]);
  if ((p = path.match(/^\/api\/users\/([A-Za-z0-9_-]+)\/comments$/)) && (m === 'GET' || m === 'POST')) return m === 'GET' ? apiCommentsGet(env, ctx, p[1]) : apiCommentsPost(req, env, ctx, p[1]);
  if ((p = path.match(/^\/api\/comments\/(\d+)$/)) && m === 'DELETE') return apiCommentDelete(env, ctx, Number(p[1]));
  if ((p = path.match(/^\/api\/users\/([A-Za-z0-9_-]+)\/reactions$/)) && (m === 'GET' || m === 'POST')) return m === 'GET' ? apiReactionsGet(env, ctx, p[1]) : apiReactionsToggle(req, env, ctx, p[1]);
  if (path === '/api/bulletin/reactions' && m === 'GET') return apiBulletinReactionsGet(env, ctx, url);
  if (path === '/api/bulletin/reactions' && m === 'POST') return apiBulletinReactionsToggle(req, env, ctx);
  if (path === '/api/reports' && m === 'POST') return apiReport(req, env, ctx);
  if (path === '/api/admin/reports' && m === 'GET') return apiAdminReportsGet(env, ctx);
  if ((p = path.match(/^\/api\/admin\/reports\/([\w-]{8,40})\/(actioned|dismissed)$/)) && m === 'POST') return apiAdminReportAction(env, ctx, p[1], p[2]);
  if ((p = path.match(/^\/admin\/evidence\/([\w-]{8,40})\/(\d+)$/)) && m === 'GET') return apiAdminEvidence(env, ctx, p[1], p[2]);
  if (path === '/api/account/avatar' && m === 'POST') return apiAvatarUpload(req, env, ctx);
  if (path === '/api/account/avatar' && m === 'DELETE') return apiAvatarDelete(env, ctx);
  if ((p = path.match(/^\/api\/avatar\/([A-Za-z0-9_-]+)$/)) && m === 'GET') return apiAvatarGet(env, ctx, p[1]);
  if (path === '/api/verified-names' && m === 'GET') return apiVerifiedNames(env, ctx);
  return null;
}
