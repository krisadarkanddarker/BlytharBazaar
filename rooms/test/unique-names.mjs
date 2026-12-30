// Run: node rooms/test/unique-names.mjs
// Display names are unique, ignoring upper/lower case.
import assert from 'node:assert/strict';
import { authRoutes } from '../src/auth.js';
import { sha256 } from '../src/util.js';
import { localDB, localKV, addUser, req } from './d1-local.mjs';

const env = { DB: localDB(), SHOTS: localKV(), BASE_PATH: '/rooms', SEASON: '11', IP_SALT: 's' };
const ctx = (user) => ({ user, guest: 'g', base: '/rooms', setCookies: [] });
async function call(user, method, path, body) {
  const r = req(method, path, body);
  try { return await authRoutes(r.request, env, ctx(user), r.url, path); } catch (e) { if (e.status) return new Response(JSON.stringify({ error: e.message }), { status: e.status }); throw e; }
}
const nameOf = (id) => env.DB.raw.prepare('SELECT display_name FROM users WHERE id = ?').get(id).display_name;

const krisa = addUser(env, 'Krisa');
const other = addUser(env, 'Other');
const full = (u) => env.DB.raw.prepare('SELECT * FROM users WHERE id = ?').get(u.id);

// Changing your name to someone else's, in any case, is refused.
let r = await call(full(other), 'POST', '/api/account', { displayName: 'krisa' });
assert.equal(r.status, 409);
assert.match((await r.json()).error, /taken/);
assert.equal(nameOf(other.id), 'Other');
r = await call(full(other), 'POST', '/api/account', { displayName: 'KRISA' });
assert.equal(r.status, 409);
// Keeping (or re-casing) your own name is fine, and so is a free one.
assert.equal((await call(full(krisa), 'POST', '/api/account', { displayName: 'krisa' })).status, 200);
assert.equal(nameOf(krisa.id), 'krisa');
assert.equal((await call(full(other), 'POST', '/api/account', { displayName: 'Glimm' })).status, 200);
assert.equal(nameOf(other.id), 'Glimm');

// A new email account whose suggested name is taken gets a number added.
async function emailSignup(email) {
  const token = 'tok-' + email;
  env.DB.raw.prepare('INSERT INTO login_links (token_hash, email, created_at, expires_at) VALUES (?,?,?,?)').run(await sha256(token), email, Date.now(), Date.now() + 60000);
  const res = await call(null, 'POST', '/api/auth/email/verify', { token });
  assert.equal(res.status, 200, await res.clone().text());
  return env.DB.raw.prepare('SELECT display_name FROM users WHERE email = ?').get(email).display_name;
}
assert.equal(await emailSignup('fresh@example.com'), 'fresh');
const n = await emailSignup('KRISA@example.com');
assert.match(n, /^KRISA\d{4}$/);
assert.notEqual(n.toLowerCase(), 'krisa');
const dupes = env.DB.raw.prepare('SELECT lower(display_name) n, count(*) c FROM users GROUP BY n HAVING c > 1').all();
assert.equal(dupes.length, 0);
console.log('unique-names: all passed');
