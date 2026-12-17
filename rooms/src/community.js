// Friends, direct messages and published kits.
import { json, fail, randomId, UserError, readJson, cleanText, cleanName, ipHash, rateLimited, season } from './util.js';

function needUser(ctx) { if (!ctx.user) throw new UserError('Sign in first.', 401); }

const AVATAR = (env, u) => (u.avatar_updated ? `${env.BASE_PATH}/api/avatar/${u.id}?v=${u.avatar_updated}` : null);
const VERIFIED_SQL = (s) => `EXISTS(SELECT 1 FROM characters c WHERE c.user_id = u.id AND c.status = 'verified' AND c.season = ${s})`;

function userCard(env, u, sNow, extra = {}) {
  return { id: u.id, name: u.display_name, avatar: AVATAR(env, u), verified: !!u.verified, ...extra };
}

// ---- Friends ------------------------------------------------------------

async function apiFriendsGet(env, ctx) {
  needUser(ctx);
  const sNow = season(env);
  const { results } = await env.DB.prepare(`
    SELECT f.status, f.created_at, f.user_id AS requester,
      u.id, u.display_name, u.avatar_updated, ${VERIFIED_SQL(sNow)} AS verified
    FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_id = ?1 THEN f.friend_id ELSE f.user_id END
    WHERE (f.user_id = ?1 OR f.friend_id = ?1)
    ORDER BY f.status DESC, f.created_at DESC LIMIT 200`).bind(ctx.user.id).all();
  const friends = [], incoming = [], outgoing = [];
  const seen = new Set();
  for (const r of results) {
    // Accepted friendships are stored as two mirrored rows — show each person once.
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const card = userCard(env, r, sNow);
    const rel = r.requester === ctx.user.id ? 'out' : 'in';
    if (r.status === 'accepted') friends.push(card);
    else if (rel === 'in') incoming.push(card);
    else outgoing.push(card);
  }
  // Unread DM counts per friend for badges.
  const { results: unread } = await env.DB.prepare(`SELECT from_id, COUNT(*) AS n FROM direct_messages WHERE to_id = ? AND read_at IS NULL GROUP BY from_id`).bind(ctx.user.id).all();
  const unreadMap = Object.fromEntries(unread.map((r) => [r.from_id, r.n]));
  for (const f of friends) f.unread = unreadMap[f.id] || 0;
  for (const f of incoming) f.unread = 0;
  return json({ friends, incoming, outgoing });
}

async function apiFriendRequest(req, env, ctx) {
  needUser(ctx);
  const b = await readJson(req);
  const name = cleanName(b.name, 'Player name');
  const target = await env.DB.prepare(`SELECT id, display_name FROM users WHERE lower(display_name) = lower(?) AND id != ?`).bind(name, ctx.user.id).first();
  if (!target) throw new UserError(`No player named "${name}". Check the spelling — it's their display name.`);
  const now = Date.now();
  // Existing row in either direction?
  const a = await env.DB.prepare('SELECT id, status, user_id FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)')
    .bind(ctx.user.id, target.id, target.id, ctx.user.id).all();
  const rows = a.results || [];
  if (rows.some((r) => r.status === 'accepted')) throw new UserError('You are already friends.');
  const reverse = rows.find((r) => r.user_id === target.id && r.friend_id === ctx.user.id);
  if (reverse && reverse.status === 'pending') {
    // They asked first — accept it instead of duplicating.
    await env.DB.prepare(`UPDATE friendships SET status = 'accepted' WHERE id = ?`).bind(reverse.id).run();
    await env.DB.prepare(`INSERT OR IGNORE INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, 'accepted', ?)`).bind(ctx.user.id, target.id, now).run();
    return json({ ok: true, accepted: true });
  }
  const existing = rows.find((r) => r.user_id === ctx.user.id && r.friend_id === target.id);
  if (existing) throw new UserError('Request already sent.');
  await env.DB.prepare(`INSERT INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, 'pending', ?)`).bind(ctx.user.id, target.id, now).run();
  return json({ ok: true });
}

async function apiFriendAction(env, ctx, otherId, action) {
  needUser(ctx);
  if (!['accept', 'decline', 'remove'].includes(action)) return fail('Unknown action.', 404);
  const now = Date.now();
  if (action === 'accept') {
    // Accept the incoming request and mirror it as accepted in both directions.
    const inc = await env.DB.prepare(`UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ? AND status = 'pending'`).bind(otherId, ctx.user.id).run();
    if (!inc.meta.changes) {
      const out = await env.DB.prepare(`UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ? AND status = 'pending'`).bind(ctx.user.id, otherId).run();
      if (!out.meta.changes) return fail('No pending request.', 404);
    }
    await env.DB.prepare(`INSERT OR IGNORE INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, 'accepted', ?)`).bind(ctx.user.id, otherId, now).run();
    await env.DB.prepare(`INSERT OR IGNORE INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, 'accepted', ?)`).bind(otherId, ctx.user.id, now).run();
  } else {
    const r = await env.DB.prepare(`DELETE FROM friendships WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?))`).bind(ctx.user.id, otherId, otherId, ctx.user.id).run();
    if (!r.meta.changes) return fail('Not found.', 404);
  }
  return json({ ok: true });
}

async function areFriends(env, a, b) {
  const r = await env.DB.prepare(`SELECT 1 FROM friendships WHERE status = 'accepted' AND ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)) LIMIT 1`).bind(a, b, b, a).first();
  return !!r;
}

// ---- Direct messages ------------------------------------------------------

function msgView(m) {
  return {
    id: m.id, from: m.from_id, to: m.to_id, text: m.body, at: m.created_at,
    kit: m.kit ? JSON.parse(m.kit) : null,
    roomId: m.room_id || null
  };
}

async function apiMessagesGet(env, ctx, otherId, url) {
  needUser(ctx);
  if (!(await areFriends(env, ctx.user.id, otherId))) throw new UserError('You can only message friends.', 403);
  const after = Number(url.searchParams.get('after')) || 0;
  const { results } = after
    ? await env.DB.prepare('SELECT * FROM direct_messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND id > ? ORDER BY id LIMIT 100').bind(ctx.user.id, otherId, otherId, ctx.user.id, after).all()
    : await env.DB.prepare('SELECT * FROM (SELECT * FROM direct_messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 100) ORDER BY id').bind(ctx.user.id, otherId, otherId, ctx.user.id).all();
  // Anything I received is now read.
  await env.DB.prepare('UPDATE direct_messages SET read_at = ? WHERE to_id = ? AND from_id = ? AND read_at IS NULL').bind(Date.now(), ctx.user.id, otherId).run();
  return json({ messages: results.map(msgView) });
}

async function apiMessagesPost(req, env, ctx, otherId) {
  needUser(ctx);
  if (!(await areFriends(env, ctx.user.id, otherId))) throw new UserError('You can only message friends.', 403);
  const ip = await ipHash(req, env);
  if (await rateLimited(env, ip, 'dm', 60, 60 * 1000)) throw new UserError('Slow down a little before sending more messages.', 429);
  const b = await readJson(req);
  const text = cleanText(b.text, { max: 1000, field: 'Message', allowEmpty: true }) || null;
  let kit = null;
  if (b.kit && typeof b.kit === 'object') {
    const payload = String(b.kit.payload || '');
    if (!payload || payload.length > 180000) throw new UserError('That kit is too large to send.');
    kit = JSON.stringify({
      name: cleanText(b.kit.name, { max: 60, field: 'Kit name' }),
      payload,
      cls: cleanText(b.kit.cls || '', { max: 30, field: 'Class', allowEmpty: true }) || null,
      gearScore: Number.isInteger(b.kit.gearScore) ? b.kit.gearScore : null,
      cost: Number.isFinite(b.kit.cost) ? Math.round(b.kit.cost) : null
    });
  }
  let roomId = null;
  if (b.roomId) {
    const room = await env.DB.prepare('SELECT id FROM rooms WHERE id = ?').bind(String(b.roomId)).first();
    if (!room) throw new UserError('That room no longer exists.', 404);
    roomId = room.id;
  }
  if (!text && !kit && !roomId) throw new UserError('Write a message or attach something.');
  const r = await env.DB.prepare('INSERT INTO direct_messages (from_id, to_id, body, kit, room_id, created_at) VALUES (?,?,?,?,?,?)')
    .bind(ctx.user.id, otherId, text, kit, roomId, Date.now()).run();
  return json({ ok: true, id: r.meta.last_row_id }, 201);
}

// ---- Published kits -------------------------------------------------------

// Tags players can apply to published kits. The first few are pre-seeded so
// they show up in suggestions before anyone uses them; the rest are the
// in-game classes.
const PRESET_TAGS = ['Normals', 'High Roller', 'Arena', 'Bard', 'Cleric', 'Fighter', 'Rogue', 'Ranger', 'Warlock', 'Wizard'];

function cleanTags(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  for (const t of input.slice(0, 8)) {
    const tag = cleanText(String(t || ''), { max: 30, field: 'Tag', allowEmpty: true }).trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

const kitTags = (k) => { try { return JSON.parse(k.tags || '[]'); } catch { return []; } };

async function apiKitsList(env, ctx, url) {
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const per = 30;
  const sNow = season(env);
  const q = cleanText(url.searchParams.get('q') || '', { max: 60, field: 'Search', allowEmpty: true });
  const cls = cleanText(url.searchParams.get('cls') || '', { max: 30, field: 'Class', allowEmpty: true });
  const tag = cleanText(url.searchParams.get('tag') || '', { max: 30, field: 'Tag', allowEmpty: true });
  const sort = url.searchParams.get('sort') || 'new';
  const order = { new: 'k.created_at DESC', old: 'k.created_at ASC', cost: 'k.cost ASC', costdesc: 'k.cost DESC', gs: 'k.gear_score DESC' }[sort] || 'k.created_at DESC';
  const where = [];
  const args = [];
  if (q) { where.push('k.name LIKE ?'); args.push(`%${q}%`); }
  if (cls) { where.push('k.cls = ?'); args.push(cls); }
  if (tag) { where.push(`EXISTS(SELECT 1 FROM json_each(k.tags) je WHERE je.value = ?)`); args.push(tag); }
  const { results: kits } = await env.DB.prepare(`SELECT k.id, k.name, k.description, k.cls, k.skin, k.gear_score, k.cost, k.created_at, k.tags,
      u.display_name AS poster, u.avatar_updated, u.id AS poster_id,
      EXISTS(SELECT 1 FROM characters c WHERE c.user_id = u.id AND c.status = 'verified' AND c.season = ${sNow}) AS poster_verified
    FROM published_kits k JOIN users u ON u.id = k.user_id${where.length ? ' WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${order} LIMIT ? OFFSET ?`)
    .bind(...args, per, (page - 1) * per).all();
  const { results: classRows } = await env.DB.prepare(`SELECT DISTINCT cls FROM published_kits WHERE cls IS NOT NULL AND cls != '' ORDER BY cls`).all();
  const { results: tagRows } = await env.DB.prepare(`SELECT je.value AS tag, COUNT(*) AS n FROM published_kits k, json_each(k.tags) je GROUP BY je.value`).all();
  return json({
    kits: kits.map((k) => ({
      id: k.id, name: k.name, description: k.description, cls: k.cls, skin: k.skin,
      gearScore: k.gear_score, cost: k.cost, createdAt: k.created_at, tags: kitTags(k),
      poster: k.poster, posterId: k.poster_id, posterVerified: !!k.poster_verified,
      posterAvatar: k.avatar_updated ? `${env.BASE_PATH}/api/avatar/${k.poster_id}?v=${k.avatar_updated}` : null
    })),
    classes: classRows.map((r) => r.cls),
    tags: tagRows.map((r) => r.tag),
    page, hasMore: kits.length === per
  });
}

// Tag suggestions for the publish dialog: every tag ever used, most-used
// first, with the pre-seeded tags always present.
async function apiKitTags(env, ctx) {
  const { results } = await env.DB.prepare(`SELECT je.value AS tag, COUNT(*) AS n FROM published_kits k, json_each(k.tags) je GROUP BY je.value`).all();
  const counts = new Map(results.map((r) => [r.tag.toLowerCase(), { tag: r.tag, count: r.n }]));
  for (const t of PRESET_TAGS) if (!counts.has(t.toLowerCase())) counts.set(t.toLowerCase(), { tag: t, count: 0 });
  const tags = [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  return json({ tags });
}

async function apiKitGet(env, ctx, id) {
  const k = await env.DB.prepare(`SELECT k.*, u.display_name AS poster FROM published_kits k JOIN users u ON u.id = k.user_id WHERE k.id = ?`).bind(id).first();
  if (!k) return fail('Kit not found.', 404);
  return json({
    id: k.id, name: k.name, description: k.description, cls: k.cls, skin: k.skin,
    payload: k.payload, gearScore: k.gear_score, cost: k.cost, createdAt: k.created_at,
    tags: kitTags(k), poster: k.poster
  });
}

async function apiKitPublish(req, env, ctx) {
  needUser(ctx);
  const b = await readJson(req);
  const name = cleanText(b.name, { max: 60, field: 'Kit name' });
  const description = cleanText(b.description, { max: 500, field: 'Description', allowEmpty: true }) || null;
  const payload = String(b.payload || '');
  if (!payload || payload.length > 180000) throw new UserError('Kit data is missing or too large.');
  const tags = cleanTags(b.tags);
  const id = randomId(12);
  await env.DB.prepare(`INSERT INTO published_kits (id, user_id, name, description, cls, skin, payload, gear_score, cost, tags, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, ctx.user.id, name, description,
      cleanText(b.cls || '', { max: 30, field: 'Class', allowEmpty: true }) || null,
      cleanText(b.skin || '', { max: 60, field: 'Skin', allowEmpty: true }) || null,
      payload,
      Number.isInteger(b.gearScore) ? b.gearScore : null,
      Number.isFinite(b.cost) ? Math.round(b.cost) : null,
      tags.length ? JSON.stringify(tags) : null,
      Date.now()).run();
  return json({ ok: true, id }, 201);
}

async function apiKitDelete(env, ctx, id) {
  needUser(ctx);
  const r = await env.DB.prepare('DELETE FROM published_kits WHERE id = ? AND user_id = ?').bind(id, ctx.user.id).run();
  if (!r.meta.changes) return fail('Kit not found.', 404);
  return json({ ok: true });
}

// ---- Router ---------------------------------------------------------------

export async function communityRoutes(req, env, ctx, url, path) {
  const m = req.method;
  let p;
  if (path === '/api/friends' && m === 'GET') return apiFriendsGet(env, ctx);
  if (path === '/api/friends/requests' && m === 'POST') return apiFriendRequest(req, env, ctx);
  if ((p = path.match(/^\/api\/friends\/([A-Za-z0-9_-]+)\/(accept|decline|remove)$/)) && m === 'POST') return apiFriendAction(env, ctx, p[1], p[2]);
  if ((p = path.match(/^\/api\/friends\/([A-Za-z0-9_-]+)\/messages$/)) && (m === 'GET' || m === 'POST')) return m === 'GET' ? apiMessagesGet(env, ctx, p[1], url) : apiMessagesPost(req, env, ctx, p[1]);
  if (path === '/api/kits' && m === 'GET') return apiKitsList(env, ctx, url);
  if (path === '/api/kits/tags' && m === 'GET') return apiKitTags(env, ctx);
  if ((p = path.match(/^\/api\/kits\/([\w-]{8,40})$/)) && m === 'GET') return apiKitGet(env, ctx, p[1]);
  if (path === '/api/kits' && m === 'POST') return apiKitPublish(req, env, ctx);
  if ((p = path.match(/^\/api\/kits\/([\w-]{8,40})$/)) && m === 'DELETE') return apiKitDelete(env, ctx, p[1]);
  return null;
}
