// Run: node rooms/test/account-delete.mjs
// Deleting an account leaves nothing that points at it, apart from moderation reports.
import assert from 'node:assert/strict';
import { authRoutes } from '../src/auth.js';
import { localDB, localKV, addUser, req } from './d1-local.mjs';

const env = { DB: localDB(), SHOTS: localKV(), BASE_PATH: '/rooms', SEASON: '11', IP_SALT: 's' };
const db = env.DB.raw;
const gone = addUser(env, 'Leaver'), stay = addUser(env, 'Stayer');
const now = Date.now();
const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
// Fill every column that names a user with the leaving account where a row can hold it.
db.prepare('INSERT INTO profile_reactions (profile_user_id, reactor_user_id, emoji, created_at) VALUES (?,?,?,?)').run(stay.id, gone.id, 'x', now);
db.prepare('INSERT INTO bulletin_reactions (post_key, reactor_user_id, emoji, created_at) VALUES (?,?,?,?)').run('p', gone.id, 'x', now);
db.prepare('INSERT INTO pin_categories (id, owner_id, name, color, created_at) VALUES (?,?,?,?,?)').run('catGone0001', gone.id, 'c', '#fff', now);
db.prepare('INSERT INTO pin_categories (id, owner_id, name, color, created_at) VALUES (?,?,?,?,?)').run('catStay0001', stay.id, 'c', '#fff', now);
db.prepare("INSERT INTO pin_category_members (category_id, user_id, can_edit, status, created_at) VALUES (?,?,1,'joined',?)").run('catGone0001', stay.id, now);
db.prepare("INSERT INTO pin_category_members (category_id, user_id, can_edit, status, created_at) VALUES (?,?,1,'joined',?)").run('catStay0001', gone.id, now);
const pin = (id, cat, by) => db.prepare('INSERT INTO map_pins (id, category_id, map, floor, room, fx, fy, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, cat, 'm', 1, 'r', 0.5, 0.5, '', by, now, now);
pin('pinA', 'catGone0001', gone.id); pin('pinB', 'catStay0001', stay.id);

const r = req('DELETE', '/api/me');
const res = await authRoutes(r.request, env, { user: db.prepare('SELECT * FROM users WHERE id = ?').get(gone.id), guest: 'g', base: '/rooms', setCookies: [] }, r.url, '/api/me');
assert.equal(res.status, 200);

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('user_reports', 'd1_migrations')").all().map((t) => t.name);
for (const t of tables) for (const c of cols(t)) {
  if (!/(user_id|_by|owner_id)$/.test(c) && c !== 'id') continue;
  const n = db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE "${c}" = ?`).get(gone.id).n;
  assert.equal(n, 0, `${t}.${c} still points at the deleted account`);
}
assert.equal(db.prepare('SELECT COUNT(*) n FROM pin_categories').get().n, 1);
assert.equal(db.prepare("SELECT COUNT(*) n FROM map_pins WHERE id = 'pinB'").get().n, 1, "other people's pins stay");
assert.equal(db.prepare('SELECT COUNT(*) n FROM pin_category_members').get().n, 0);
console.log('account delete: all checks passed');
