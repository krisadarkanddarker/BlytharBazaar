// Friends, direct messages and published kits.
import { json, fail, randomId, UserError, readJson, cleanText, cleanName, ipHash, rateLimited, season, notify } from './util.js';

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
  if (await rateLimited(env, 'u:' + ctx.user.id, 'friendreq', FRIEND_REQUESTS_PER_HOUR, HOUR)) throw new UserError('Too many friend requests. Try again later.', 429);
  const name = cleanName(b.name, 'Player name');
  const target = await env.DB.prepare(`SELECT id, display_name FROM users WHERE lower(display_name) = lower(?) AND id != ?`).bind(name, ctx.user.id).first();
  if (!target) throw new UserError(`No player named "${name}". Check the spelling — it's their display name.`);
  if (await isBlocked(env, ctx.user.id, target.id)) throw new UserError("You can't add this player.");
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
    await notify(env, target.id, 'friend', `${ctx.user.display_name || 'A player'} accepted your friend request.`, `${env.BASE_PATH}/friends`);
    return json({ ok: true, accepted: true });
  }
  const existing = rows.find((r) => r.user_id === ctx.user.id && r.friend_id === target.id);
  if (existing) throw new UserError('Request already sent.');
  await env.DB.prepare(`INSERT INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, 'pending', ?)`).bind(ctx.user.id, target.id, now).run();
  await notify(env, target.id, 'friend', `${ctx.user.display_name || 'A player'} wants to be your friend.`, `${env.BASE_PATH}/friends`);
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
    await notify(env, otherId, 'friend', `${ctx.user.display_name || 'A player'} accepted your friend request.`, `${env.BASE_PATH}/friends`);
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

// ---- Blocks ---------------------------------------------------------------

async function isBlocked(env, a, b) {
  const r = await env.DB.prepare(`SELECT 1 FROM user_blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?) LIMIT 1`).bind(a, b, b, a).first();
  return !!r;
}

// Author ids hidden from a viewer on a given profile: people the viewer or the
// profile owner blocked, plus anyone who blocked the viewer.
async function hiddenAuthors(env, viewerId, ownerId) {
  const ids = new Set([viewerId, ownerId].filter(Boolean));
  const { results } = await env.DB.prepare(`SELECT blocked_id AS id FROM user_blocks WHERE user_id IN (${[...ids].map(() => '?').join(',')})
    UNION SELECT user_id AS id FROM user_blocks WHERE blocked_id = ?`).bind(...ids, viewerId || '').all();
  return new Set(results.map((r) => r.id));
}

async function apiBlocksGet(env, ctx) {
  needUser(ctx);
  const sNow = season(env);
  const { results } = await env.DB.prepare(`SELECT u.id, u.display_name, u.avatar_updated,
      EXISTS(SELECT 1 FROM characters c WHERE c.user_id = u.id AND c.status = 'verified' AND c.season = ${sNow}) AS verified
    FROM user_blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ? ORDER BY b.created_at DESC`).bind(ctx.user.id).all();
  return json({
    blocked: results.map((u) => ({
      id: u.id, name: u.display_name, verified: !!u.verified,
      avatar: u.avatar_updated ? `${env.BASE_PATH}/api/avatar/${u.id}?v=${u.avatar_updated}` : null
    }))
  });
}

async function apiBlock(req, env, ctx, otherId) {
  needUser(ctx);
  if (otherId === ctx.user.id) throw new UserError("You can't block yourself.");
  const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(otherId).first();
  if (!target) throw new UserError('Player not found.', 404);
  await env.DB.prepare('INSERT OR IGNORE INTO user_blocks (user_id, blocked_id, created_at) VALUES (?,?,?)').bind(ctx.user.id, otherId, Date.now()).run();
  // Blocking also ends the friendship and hides existing DMs.
  await env.DB.prepare('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').bind(ctx.user.id, otherId, otherId, ctx.user.id).run();
  return json({ ok: true });
}

async function apiUnblock(env, ctx, otherId) {
  needUser(ctx);
  await env.DB.prepare('DELETE FROM user_blocks WHERE user_id = ? AND blocked_id = ?').bind(ctx.user.id, otherId).run();
  return json({ ok: true });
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
  if (await isBlocked(env, ctx.user.id, otherId)) throw new UserError('You can only message friends.', 403);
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
  if (await isBlocked(env, ctx.user.id, otherId)) throw new UserError('You can only message friends.', 403);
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
  const preview = text || (kit ? `sent you a kit: ${JSON.parse(kit).name}` : 'shared a room with you');
  await notify(env, otherId, 'dm', `${ctx.user.display_name || 'A friend'} ${preview}.`, `${env.BASE_PATH}/friends`);
  return json({ ok: true, id: r.meta.last_row_id }, 201);
}

// ---- Published kits -------------------------------------------------------

// Tags players can apply to published kits. The first few are pre-seeded so
// they show up in suggestions before anyone uses them; the rest are the
// in-game classes.
const PRESET_TAGS = ['Squire', 'Normals', 'High Roller', 'Arena', 'Bard', 'Cleric', 'Fighter', 'Rogue', 'Ranger', 'Warlock', 'Wizard'];
const PRESET_GAMEMODES = ['Normals', 'High Roller', 'Arena'];
const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR;
// Per-account caps so one account can't flood the kits list or the database.
const KIT_PUBLISH_PER_HOUR = 10, KIT_PUBLISH_PER_DAY = 30, KIT_UPDATE_PER_HOUR = 60;
const FRIEND_REQUESTS_PER_HOUR = 30;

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
const kitVitals = (v) => { try { const j = JSON.parse(v || 'null'); return Array.isArray(j) ? j : null; } catch { return null; } };

async function apiKitsList(env, ctx, url) {
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const per = Math.min(200, Math.max(1, parseInt(url.searchParams.get('per') || '30', 10) || 30));
  const sNow = season(env);
  const q = cleanText(url.searchParams.get('q') || '', { max: 60, field: 'Search', allowEmpty: true });
  const cls = cleanText(url.searchParams.get('cls') || '', { max: 30, field: 'Class', allowEmpty: true });
  const tag = cleanText(url.searchParams.get('tag') || '', { max: 30, field: 'Tag', allowEmpty: true });
  const gm = cleanText(url.searchParams.get('gm') || '', { max: 30, field: 'Gamemode', allowEmpty: true });
  const creator = cleanText(url.searchParams.get('creator') || '', { max: 40, field: 'Creator', allowEmpty: true });
  const author = cleanText(url.searchParams.get('author') || '', { max: 40, field: 'Author', allowEmpty: true });
  const sort = url.searchParams.get('sort') || 'new';
  const order = { new: 'k.created_at DESC', old: 'k.created_at ASC', cost: 'k.cost ASC', costdesc: 'k.cost DESC', gs: 'k.gear_score DESC', top: 'likes DESC, k.created_at DESC' }[sort] || 'k.created_at DESC';
  const where = [];
  const args = [];
  // Search matches the kit name or any of its tags.
  if (q) { where.push('(k.name LIKE ? OR EXISTS(SELECT 1 FROM json_each(k.tags) je WHERE je.value LIKE ?))'); args.push(`%${q}%`, `%${q}%`); }
  if (cls) { where.push('k.cls = ?'); args.push(cls); }
  if (tag) { where.push(`EXISTS(SELECT 1 FROM json_each(k.tags) je WHERE je.value = ?)`); args.push(tag); }
  if (gm) { where.push('k.gamemode = ?'); args.push(gm); }
  if (creator) { where.push('u.display_name LIKE ?'); args.push(`%${creator}%`); }
  if (author) { where.push('u.id = ?'); args.push(author); }
  if (ctx.user) { where.push(`NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id = ? AND b.blocked_id = u.id) OR (b.user_id = u.id AND b.blocked_id = ?))`); args.push(ctx.user.id, ctx.user.id); }
  const { results: kits } = await env.DB.prepare(`SELECT k.id, k.name, k.description, k.cls, k.skin, k.gear_score, k.cost, k.created_at, k.tags, k.patch, k.gamemode, k.vitals,
      u.display_name AS poster, u.avatar_updated, u.id AS poster_id,
      (SELECT COUNT(*) FROM kit_likes l WHERE l.kit_id = k.id) AS likes,
      EXISTS(SELECT 1 FROM kit_likes l WHERE l.kit_id = k.id AND l.user_id = ?) AS liked,
      EXISTS(SELECT 1 FROM characters c WHERE c.user_id = u.id AND c.status = 'verified' AND c.season = ${sNow}) AS poster_verified
    FROM published_kits k JOIN users u ON u.id = k.user_id${where.length ? ' WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${order} LIMIT ? OFFSET ?`)
    .bind(ctx.user?.id || '', ...args, per, (page - 1) * per).all();
  const { results: classRows } = await env.DB.prepare(`SELECT DISTINCT cls FROM published_kits WHERE cls IS NOT NULL AND cls != '' ORDER BY cls`).all();
  const { results: tagRows } = await env.DB.prepare(`SELECT je.value AS tag, COUNT(*) AS n FROM published_kits k, json_each(k.tags) je GROUP BY je.value`).all();
  const { results: gmRows } = await env.DB.prepare(`SELECT DISTINCT gamemode FROM published_kits WHERE gamemode IS NOT NULL AND gamemode != '' ORDER BY gamemode`).all();
  const { results: creatorRows } = await env.DB.prepare(`SELECT DISTINCT u.display_name AS name FROM published_kits k JOIN users u ON u.id = k.user_id WHERE u.display_name IS NOT NULL ORDER BY name`).all();
  return json({
    kits: kits.map((k) => ({
      id: k.id, name: k.name, description: k.description, cls: k.cls, skin: k.skin, gamemode: k.gamemode,
      gearScore: k.gear_score, cost: k.cost, createdAt: k.created_at, patch: k.patch, tags: kitTags(k), vitals: kitVitals(k.vitals),
      likes: k.likes || 0, liked: !!k.liked,
      poster: k.poster, posterId: k.poster_id, posterVerified: !!k.poster_verified,
      posterAvatar: k.avatar_updated ? `${env.BASE_PATH}/api/avatar/${k.poster_id}?v=${k.avatar_updated}` : null
    })),
    classes: classRows.map((r) => r.cls),
    tags: tagRows.map((r) => r.tag),
    gamemodes: [...new Set([...PRESET_GAMEMODES, ...gmRows.map((r) => r.gamemode)])].sort((a, b) => a.localeCompare(b)),
    creators: creatorRows.map((r) => r.name),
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
    payload: k.payload, gearScore: k.gear_score, cost: k.cost, createdAt: k.created_at, patch: k.patch, gamemode: k.gamemode,
    tags: kitTags(k), vitals: kitVitals(k.vitals), poster: k.poster
  });
}

async function apiKitPublish(req, env, ctx) {
  needUser(ctx);
  const b = await readJson(req);
  const who = 'u:' + ctx.user.id;
  if (await rateLimited(env, who, 'kitpub', KIT_PUBLISH_PER_HOUR, HOUR) || await rateLimited(env, who, 'kitpubday', KIT_PUBLISH_PER_DAY, DAY)) {
    throw new UserError('You have published a lot of kits recently. Try again later.', 429);
  }
  const name = cleanText(b.name, { max: 60, field: 'Kit name' });
  const description = cleanText(b.description, { max: 500, field: 'Description', allowEmpty: true }) || null;
  const payload = String(b.payload || '');
  if (!payload || payload.length > 180000) throw new UserError('Kit data is missing or too large.');
  const tags = cleanTags(b.tags);
  const id = randomId(12);
  const vitals = typeof b.vitals === 'string' && b.vitals.length <= 40000 ? b.vitals : null;
  await env.DB.prepare(`INSERT INTO published_kits (id, user_id, name, description, cls, skin, payload, gear_score, cost, tags, patch, gamemode, vitals, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, ctx.user.id, name, description,
      cleanText(b.cls || '', { max: 30, field: 'Class', allowEmpty: true }) || null,
      cleanText(b.skin || '', { max: 60, field: 'Skin', allowEmpty: true }) || null,
      payload,
      Number.isInteger(b.gearScore) ? b.gearScore : null,
      Number.isFinite(b.cost) ? Math.round(b.cost) : null,
      tags.length ? JSON.stringify(tags) : null,
      cleanText(b.patch || '', { max: 40, field: 'Patch', allowEmpty: true }) || null,
      cleanText(b.gamemode || '', { max: 30, field: 'Gamemode', allowEmpty: true }) || null,
      vitals,
      Date.now()).run();
  return json({ ok: true, id }, 201);
}

// Likes: one per account per kit; liking again takes it back. Not on your own kit.
async function apiKitLike(req, env, ctx, id) {
  needUser(ctx);
  const ip = await ipHash(req, env);
  if (await rateLimited(env, ip, 'kitlike', 300, 60 * 60 * 1000)) throw new UserError('Slow down a little.', 429);
  const k = await env.DB.prepare('SELECT user_id FROM published_kits WHERE id = ?').bind(id).first();
  if (!k) throw new UserError('Kit not found.', 404);
  if (k.user_id === ctx.user.id) throw new UserError("You can't like your own kit.");
  if (await isBlocked(env, ctx.user.id, k.user_id)) throw new UserError("You can't like this kit.");
  const del = await env.DB.prepare('DELETE FROM kit_likes WHERE kit_id = ? AND user_id = ?').bind(id, ctx.user.id).run();
  const liked = !(del.meta?.changes > 0);
  if (liked) await env.DB.prepare('INSERT OR IGNORE INTO kit_likes (kit_id, user_id, created_at) VALUES (?,?,?)').bind(id, ctx.user.id, Date.now()).run();
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM kit_likes WHERE kit_id = ?').bind(id).first();
  return json({ ok: true, liked, likes: n?.n || 0 });
}

async function apiKitDelete(env, ctx, id) {
  needUser(ctx);
  const r = await env.DB.prepare('DELETE FROM published_kits WHERE id = ? AND user_id = ?').bind(id, ctx.user.id).run();
  if (!r.meta.changes) return fail('Kit not found.', 404);
  await env.DB.prepare('DELETE FROM kit_likes WHERE kit_id = ?').bind(id).run();
  return json({ ok: true });
}

// Owners can replace a published kit's contents and metadata in place.
async function apiKitUpdate(req, env, ctx, id) {
  needUser(ctx);
  const b = await readJson(req);
  if (await rateLimited(env, 'u:' + ctx.user.id, 'kitupd', KIT_UPDATE_PER_HOUR, HOUR)) throw new UserError('Slow down a little before saving more kit changes.', 429);
  const name = cleanText(b.name, { max: 60, field: 'Kit name' });
  const description = cleanText(b.description, { max: 500, field: 'Description', allowEmpty: true }) || null;
  const payload = String(b.payload || '');
  if (!payload || payload.length > 180000) throw new UserError('Kit data is missing or too large.');
  const tags = cleanTags(b.tags);
  const vitals = typeof b.vitals === 'string' && b.vitals.length <= 40000 ? b.vitals : null;
  const r = await env.DB.prepare(`UPDATE published_kits SET name = ?, description = ?, cls = ?, skin = ?, payload = ?, gear_score = ?, cost = ?, tags = ?, patch = ?, gamemode = ?, vitals = ?
    WHERE id = ? AND user_id = ?`)
    .bind(name, description,
      cleanText(b.cls || '', { max: 30, field: 'Class', allowEmpty: true }) || null,
      cleanText(b.skin || '', { max: 60, field: 'Skin', allowEmpty: true }) || null,
      payload,
      Number.isInteger(b.gearScore) ? b.gearScore : null,
      Number.isFinite(b.cost) ? Math.round(b.cost) : null,
      tags.length ? JSON.stringify(tags) : null,
      cleanText(b.patch || '', { max: 40, field: 'Patch', allowEmpty: true }) || null,
      cleanText(b.gamemode || '', { max: 30, field: 'Gamemode', allowEmpty: true }) || null,
      vitals, id, ctx.user.id).run();
  if (!r.meta.changes) return fail('Kit not found.', 404);
  return json({ ok: true });
}

// ---- Notifications ---------------------------------------------------------

async function apiNotificationsGet(env, ctx, url) {
  needUser(ctx);
  // Read notifications are mail: they self-destruct 48h after being opened.
  await env.DB.prepare('DELETE FROM notifications WHERE user_id = ? AND read_at IS NOT NULL AND read_at < ?')
    .bind(ctx.user.id, Date.now() - 48 * 60 * 60 * 1000).run();
  const unreadOnly = url.searchParams.get('unread') === '1';
  const { results } = await env.DB.prepare(`SELECT id, kind, text, link, created_at, read_at FROM notifications
    WHERE user_id = ?${unreadOnly ? ' AND read_at IS NULL' : ''} ORDER BY id DESC LIMIT 50`).bind(ctx.user.id).all();
  const { results: c } = await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').bind(ctx.user.id).all();
  return json({
    unread: c[0]?.n || 0,
    notifications: results.map((n) => ({ id: n.id, kind: n.kind, text: n.text, link: n.link, at: n.created_at, read: !!n.read_at }))
  });
}

async function apiNotificationsRead(req, env, ctx) {
  needUser(ctx);
  const b = await readJson(req);
  if (b.all) await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').bind(Date.now(), ctx.user.id).run();
  else if (b.id) await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?').bind(Date.now(), Number(b.id), ctx.user.id).run();
  return json({ ok: true });
}

// ---- Router ---------------------------------------------------------------

export async function communityRoutes(req, env, ctx, url, path) {
  const m = req.method;
  let p;
  if (path === '/api/friends' && m === 'GET') return apiFriendsGet(env, ctx);
  if (path === '/api/me/blocks' && m === 'GET') return apiBlocksGet(env, ctx);
  if (path === '/api/me/blocks' && m === 'POST') return apiBlock(req, env, ctx, String((await readJson(req)).userId || ''));
  if ((p = path.match(/^\/api\/me\/blocks\/([A-Za-z0-9_-]+)$/)) && m === 'DELETE') return apiUnblock(env, ctx, p[1]);
  if (path === '/api/me/notifications' && m === 'GET') return apiNotificationsGet(env, ctx, url);
  if (path === '/api/me/notifications/read' && m === 'POST') return apiNotificationsRead(req, env, ctx);
  if (path === '/api/friends/requests' && m === 'POST') return apiFriendRequest(req, env, ctx);
  if ((p = path.match(/^\/api\/friends\/([A-Za-z0-9_-]+)\/(accept|decline|remove)$/)) && m === 'POST') return apiFriendAction(env, ctx, p[1], p[2]);
  if ((p = path.match(/^\/api\/friends\/([A-Za-z0-9_-]+)\/messages$/)) && (m === 'GET' || m === 'POST')) return m === 'GET' ? apiMessagesGet(env, ctx, p[1], url) : apiMessagesPost(req, env, ctx, p[1]);
  if (path === '/api/kits' && m === 'GET') return apiKitsList(env, ctx, url);
  if (path === '/api/kits/tags' && m === 'GET') return apiKitTags(env, ctx);
  if ((p = path.match(/^\/api\/kits\/([\w-]{8,40})$/)) && m === 'GET') return apiKitGet(env, ctx, p[1]);
  if (path === '/api/kits' && m === 'POST') return apiKitPublish(req, env, ctx);
  if ((p = path.match(/^\/api\/kits\/([\w-]{8,40})\/like$/)) && m === 'POST') return apiKitLike(req, env, ctx, p[1]);
  if ((p = path.match(/^\/api\/kits\/([\w-]{8,40})$/)) && m === 'DELETE') return apiKitDelete(env, ctx, p[1]);
  if ((p = path.match(/^\/api\/kits\/([\w-]{8,40})$/)) && m === 'PUT') return apiKitUpdate(req, env, ctx, p[1]);
  return null;
}
