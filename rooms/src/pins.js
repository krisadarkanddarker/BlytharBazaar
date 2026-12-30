// Dungeon Map pins (blytharbazaar.com/map). Signed-in players keep pins in
// categories; the owner can invite friends to a category with view or edit
// rights, change those rights, and remove anyone. Pins take their colour
// from their category.
import { json, fail, randomId, UserError, readJson, cleanText, notify } from './util.js';

const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#e5e7eb'];
const MAX_CATEGORIES = 20;
const MAX_PINS_PER_CATEGORY = 500;
const MAX_MEMBERS = 30;
const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const REF_RE = /^[A-Za-z0-9_.:-]{1,120}$/; // map key and room id from DarkerDB

function needUser(ctx) { if (!ctx.user) throw new UserError('Sign in to use pins.', 401); }
const color = (v) => (COLORS.includes(v) ? v : COLORS[0]);
const frac = (v, field) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new UserError(`${field} is out of range.`);
  return Math.round(n * 10000) / 10000;
};
const ref = (v, field) => {
  const s = String(v ?? '');
  if (!REF_RE.test(s)) throw new UserError(`${field} is not valid.`);
  return s;
};

// The viewer's access to a category: 'owner', 'edit', 'view', 'invited' or null.
async function access(env, userId, catId) {
  const c = await env.DB.prepare('SELECT * FROM pin_categories WHERE id = ?').bind(catId).first();
  if (!c) return { cat: null, role: null };
  if (c.owner_id === userId) return { cat: c, role: 'owner' };
  const m = await env.DB.prepare('SELECT can_edit, status FROM pin_category_members WHERE category_id = ? AND user_id = ?').bind(catId, userId).first();
  if (!m) return { cat: c, role: null };
  if (m.status !== 'joined') return { cat: c, role: 'invited' };
  return { cat: c, role: m.can_edit ? 'edit' : 'view' };
}
async function needRole(env, ctx, catId, roles) {
  if (!ID_RE.test(catId)) throw new UserError('Category not found.', 404);
  const a = await access(env, ctx.user.id, catId);
  if (!a.cat || !a.role) throw new UserError('Category not found.', 404);
  if (!roles.includes(a.role)) throw new UserError("You can't do that in this category.", 403);
  return a;
}

async function isBlocked(env, a, b) {
  const r = await env.DB.prepare('SELECT 1 FROM user_blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?) LIMIT 1').bind(a, b, b, a).first();
  return !!r;
}

// ---- categories ----

async function listCategories(env, ctx) {
  needUser(ctx);
  const uid = ctx.user.id;
  const { results } = await env.DB.prepare(`
    SELECT c.*, u.display_name AS owner_name,
      CASE WHEN c.owner_id = ?1 THEN 'owner' WHEN m.status = 'invited' THEN 'invited' WHEN m.can_edit = 1 THEN 'edit' ELSE 'view' END AS role,
      (SELECT COUNT(*) FROM map_pins p WHERE p.category_id = c.id) AS pin_count
    FROM pin_categories c
    LEFT JOIN pin_category_members m ON m.category_id = c.id AND m.user_id = ?1
    LEFT JOIN users u ON u.id = c.owner_id
    WHERE c.owner_id = ?1 OR m.user_id = ?1
    ORDER BY c.created_at`).bind(uid).all();
  const owned = results.filter((c) => c.role === 'owner').map((c) => c.id);
  const members = {};
  if (owned.length) {
    const { results: ms } = await env.DB.prepare(`
      SELECT m.category_id, m.user_id, m.can_edit, m.status, u.display_name
      FROM pin_category_members m JOIN users u ON u.id = m.user_id
      WHERE m.category_id IN (${owned.map(() => '?').join(',')}) ORDER BY m.created_at`).bind(...owned).all();
    for (const m of ms) (members[m.category_id] ||= []).push({ id: m.user_id, name: m.display_name, canEdit: !!m.can_edit, status: m.status });
  }
  return json({
    colors: COLORS,
    categories: results.map((c) => ({
      id: c.id, name: c.name, color: c.color, role: c.role, pinCount: c.pin_count,
      owner: { id: c.owner_id, name: c.owner_name },
      members: c.role === 'owner' ? members[c.id] || [] : undefined,
    })),
  });
}

async function createCategory(req, env, ctx) {
  needUser(ctx);
  const b = await readJson(req);
  const name = cleanText(b.name, { max: 40, field: 'Category name' });
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM pin_categories WHERE owner_id = ?').bind(ctx.user.id).first();
  if ((n?.n || 0) >= MAX_CATEGORIES) throw new UserError(`You can have up to ${MAX_CATEGORIES} categories.`);
  const id = randomId(12);
  await env.DB.prepare('INSERT INTO pin_categories (id, owner_id, name, color, created_at) VALUES (?,?,?,?,?)')
    .bind(id, ctx.user.id, name, color(b.color), Date.now()).run();
  return json({ id });
}

async function updateCategory(req, env, ctx, catId) {
  needUser(ctx);
  await needRole(env, ctx, catId, ['owner']);
  const b = await readJson(req);
  if (b.name !== undefined) await env.DB.prepare('UPDATE pin_categories SET name = ? WHERE id = ?').bind(cleanText(b.name, { max: 40, field: 'Category name' }), catId).run();
  if (b.color !== undefined) await env.DB.prepare('UPDATE pin_categories SET color = ? WHERE id = ?').bind(color(b.color), catId).run();
  return json({ ok: true });
}

async function deleteCategory(env, ctx, catId) {
  needUser(ctx);
  await needRole(env, ctx, catId, ['owner']);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM map_pins WHERE category_id = ?').bind(catId),
    env.DB.prepare('DELETE FROM pin_category_members WHERE category_id = ?').bind(catId),
    env.DB.prepare('DELETE FROM pin_categories WHERE id = ?').bind(catId),
  ]);
  return json({ ok: true });
}

// ---- members ----

async function inviteMember(req, env, ctx, catId) {
  needUser(ctx);
  const { cat } = await needRole(env, ctx, catId, ['owner']);
  const b = await readJson(req);
  const friendId = String(b.userId || '');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(friendId)) throw new UserError('Pick a friend to invite.');
  if (friendId === ctx.user.id) throw new UserError("You're already the owner.");
  const f = await env.DB.prepare(`SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'accepted'`).bind(ctx.user.id, friendId).first();
  if (!f) throw new UserError('You can only invite friends.', 403);
  if (await isBlocked(env, ctx.user.id, friendId)) throw new UserError("You can't invite this player.", 403);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM pin_category_members WHERE category_id = ?').bind(catId).first();
  if ((n?.n || 0) >= MAX_MEMBERS) throw new UserError(`A category can have up to ${MAX_MEMBERS} friends.`);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO pin_category_members (category_id, user_id, can_edit, status, created_at) VALUES (?,?,?,?,?)')
    .bind(catId, friendId, b.canEdit ? 1 : 0, 'invited', Date.now()).run();
  if (!r.meta.changes) throw new UserError('That friend is already invited.');
  await notify(env, friendId, 'pins', `${ctx.user.display_name || 'A friend'} invited you to their map pins "${cat.name}".`, '/map');
  return json({ ok: true });
}

async function updateMember(req, env, ctx, catId, memberId) {
  needUser(ctx);
  await needRole(env, ctx, catId, ['owner']);
  const b = await readJson(req);
  const r = await env.DB.prepare('UPDATE pin_category_members SET can_edit = ? WHERE category_id = ? AND user_id = ?').bind(b.canEdit ? 1 : 0, catId, memberId).run();
  if (!r.meta.changes) return fail('Not a member.', 404);
  return json({ ok: true });
}

// Owner removes anyone; a member can leave or decline an invite themselves.
async function removeMember(env, ctx, catId, memberId) {
  needUser(ctx);
  const allowed = memberId === ctx.user.id ? ['edit', 'view', 'invited'] : ['owner'];
  await needRole(env, ctx, catId, allowed);
  const r = await env.DB.prepare('DELETE FROM pin_category_members WHERE category_id = ? AND user_id = ?').bind(catId, memberId).run();
  if (!r.meta.changes) return fail('Not a member.', 404);
  return json({ ok: true });
}

async function joinCategory(env, ctx, catId) {
  needUser(ctx);
  await needRole(env, ctx, catId, ['invited']);
  await env.DB.prepare(`UPDATE pin_category_members SET status = 'joined' WHERE category_id = ? AND user_id = ?`).bind(catId, ctx.user.id).run();
  return json({ ok: true });
}

// ---- pins ----

async function listPins(env, ctx, url) {
  needUser(ctx);
  const map = ref(url.searchParams.get('map'), 'Map');
  const { results } = await env.DB.prepare(`
    SELECT p.*, u.display_name AS by_name FROM map_pins p
    JOIN pin_categories c ON c.id = p.category_id
    LEFT JOIN pin_category_members m ON m.category_id = c.id AND m.user_id = ?1 AND m.status = 'joined'
    LEFT JOIN users u ON u.id = p.created_by
    WHERE p.map = ?2 AND (c.owner_id = ?1 OR m.user_id IS NOT NULL)
    ORDER BY p.created_at LIMIT 2000`).bind(ctx.user.id, map).all();
  return json({
    pins: results.map((p) => ({ id: p.id, categoryId: p.category_id, map: p.map, floor: p.floor, room: p.room, fx: p.fx, fy: p.fy, note: p.note || '', by: p.by_name || null, mine: p.created_by === ctx.user.id })),
  });
}

async function createPin(req, env, ctx) {
  needUser(ctx);
  const b = await readJson(req);
  const catId = String(b.categoryId || '');
  await needRole(env, ctx, catId, ['owner', 'edit']);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM map_pins WHERE category_id = ?').bind(catId).first();
  if ((n?.n || 0) >= MAX_PINS_PER_CATEGORY) throw new UserError(`A category can hold up to ${MAX_PINS_PER_CATEGORY} pins.`);
  const floor = Math.trunc(Number(b.floor));
  if (!Number.isFinite(floor) || floor < 0 || floor > 20) throw new UserError('Floor is not valid.');
  const id = randomId(12);
  const now = Date.now();
  const note = b.note ? cleanText(b.note, { max: 120, field: 'Note', allowEmpty: true }) : '';
  await env.DB.prepare('INSERT INTO map_pins (id, category_id, map, floor, room, fx, fy, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, catId, ref(b.map, 'Map'), floor, ref(b.room, 'Room'), frac(b.fx, 'Position'), frac(b.fy, 'Position'), note, ctx.user.id, now, now).run();
  return json({ id });
}

async function pinAccess(env, ctx, pinId) {
  if (!ID_RE.test(pinId)) throw new UserError('Pin not found.', 404);
  const p = await env.DB.prepare('SELECT category_id, created_by FROM map_pins WHERE id = ?').bind(pinId).first();
  if (!p) throw new UserError('Pin not found.', 404);
  const a = await needRole(env, ctx, p.category_id, ['owner', 'edit']);
  return { pin: p, role: a.role };
}

async function updatePin(req, env, ctx, pinId) {
  needUser(ctx);
  const { pin, role } = await pinAccess(env, ctx, pinId);
  const b = await readJson(req);
  const sets = [], vals = [];
  if (b.note !== undefined) { sets.push('note = ?'); vals.push(b.note ? cleanText(b.note, { max: 120, field: 'Note', allowEmpty: true }) : ''); }
  if (b.fx !== undefined) { sets.push('fx = ?'); vals.push(frac(b.fx, 'Position')); }
  if (b.fy !== undefined) { sets.push('fy = ?'); vals.push(frac(b.fy, 'Position')); }
  if (b.categoryId !== undefined) {
    const to = String(b.categoryId);
    if (to !== pin.category_id) {
      // An editor can change pins in someone's category, but only the category
      // owner or the pin's own creator can take a pin out of it.
      if (role !== 'owner' && pin.created_by !== ctx.user.id) throw new UserError('Only the category owner or whoever placed this pin can move it to another category.', 403);
      await needRole(env, ctx, to, ['owner', 'edit']);
      const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM map_pins WHERE category_id = ?').bind(to).first();
      if ((n?.n || 0) >= MAX_PINS_PER_CATEGORY) throw new UserError(`A category can hold up to ${MAX_PINS_PER_CATEGORY} pins.`);
      sets.push('category_id = ?'); vals.push(to);
    }
  }
  if (!sets.length) return json({ ok: true });
  sets.push('updated_at = ?'); vals.push(Date.now());
  await env.DB.prepare(`UPDATE map_pins SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, pinId).run();
  return json({ ok: true });
}

async function deletePin(env, ctx, pinId) {
  needUser(ctx);
  await pinAccess(env, ctx, pinId);
  await env.DB.prepare('DELETE FROM map_pins WHERE id = ?').bind(pinId).run();
  return json({ ok: true });
}

export async function pinRoutes(req, env, ctx, url, path) {
  if (!path.startsWith('/api/pins')) return null;
  const m = req.method;
  let p;
  if (path === '/api/pins/categories' && m === 'GET') return listCategories(env, ctx);
  if (path === '/api/pins/categories' && m === 'POST') return createCategory(req, env, ctx);
  if ((p = path.match(/^\/api\/pins\/categories\/([A-Za-z0-9_-]+)$/))) {
    if (m === 'PATCH') return updateCategory(req, env, ctx, p[1]);
    if (m === 'DELETE') return deleteCategory(env, ctx, p[1]);
  }
  if ((p = path.match(/^\/api\/pins\/categories\/([A-Za-z0-9_-]+)\/join$/)) && m === 'POST') return joinCategory(env, ctx, p[1]);
  if ((p = path.match(/^\/api\/pins\/categories\/([A-Za-z0-9_-]+)\/members$/)) && m === 'POST') return inviteMember(req, env, ctx, p[1]);
  if ((p = path.match(/^\/api\/pins\/categories\/([A-Za-z0-9_-]+)\/members\/([A-Za-z0-9_-]+)$/))) {
    if (m === 'PATCH') return updateMember(req, env, ctx, p[1], p[2]);
    if (m === 'DELETE') return removeMember(env, ctx, p[1], p[2]);
  }
  if (path === '/api/pins' && m === 'GET') return listPins(env, ctx, url);
  if (path === '/api/pins' && m === 'POST') return createPin(req, env, ctx);
  if ((p = path.match(/^\/api\/pins\/([A-Za-z0-9_-]+)$/))) {
    if (m === 'PATCH') return updatePin(req, env, ctx, p[1]);
    if (m === 'DELETE') return deletePin(env, ctx, p[1]);
  }
  return json({ error: 'Not found.' }, 404);
}
