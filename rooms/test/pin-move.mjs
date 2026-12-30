// Run: node rooms/test/pin-move.mjs
// Editors can't take the owner's pins out of the owner's category.
import assert from 'node:assert/strict';
import { pinRoutes } from '../src/pins.js';
import { localDB, localKV, addUser, req } from './d1-local.mjs';

const env = { DB: localDB(), SHOTS: localKV(), BASE_PATH: '/rooms', SEASON: '11', IP_SALT: 's' };
const db = env.DB.raw;
const ctx = (user) => ({ user, guest: 'g', base: '/rooms', setCookies: [] });
async function move(user, pinId, categoryId) {
  const r = req('PATCH', '/api/pins/' + pinId, { categoryId });
  try { return await pinRoutes(r.request, env, ctx(user), r.url, '/api/pins/' + pinId); } catch (e) { if (e.status) return new Response(null, { status: e.status }); throw e; }
}
const owner = addUser(env, 'Owner'), editor = addUser(env, 'Editor');
const now = Date.now();
const cat = (id, by) => db.prepare('INSERT INTO pin_categories (id, owner_id, name, color, created_at) VALUES (?,?,?,?,?)').run(id, by.id, id, '#fff', now);
cat('catOwner0001', owner); cat('catEditor001', editor); cat('catOwner0002', owner);
db.prepare("INSERT INTO pin_category_members (category_id, user_id, can_edit, status, created_at) VALUES (?,?,1,'joined',?)").run('catOwner0001', editor.id, now);
const pin = (id, catId, by) => db.prepare('INSERT INTO map_pins (id, category_id, map, floor, room, fx, fy, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, catId, 'm', 1, 'r', 0.5, 0.5, '', by.id, now, now);
pin('pinByOwner01', 'catOwner0001', owner);
pin('pinByEditor1', 'catOwner0001', editor);
const where = (id) => db.prepare('SELECT category_id c FROM map_pins WHERE id = ?').get(id).c;

// Editor can't move the owner's pin into their own category.
assert.equal((await move(editor, 'pinByOwner01', 'catEditor001')).status, 403);
assert.equal(where('pinByOwner01'), 'catOwner0001');
// Editor can move a pin they placed themselves.
assert.equal((await move(editor, 'pinByEditor1', 'catEditor001')).status, 200);
assert.equal(where('pinByEditor1'), 'catEditor001');
// The owner can move any pin between their own categories.
assert.equal((await move(owner, 'pinByOwner01', 'catOwner0002')).status, 200);
assert.equal(where('pinByOwner01'), 'catOwner0002');
// Moving to a category you can't edit is refused.
assert.equal((await move(owner, 'pinByOwner01', 'catEditor001')).status, 404);
// Same category is a no-op, not an error.
assert.equal((await move(owner, 'pinByOwner01', 'catOwner0002')).status, 200);
console.log('pin move: all checks passed');
