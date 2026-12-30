// Run: node rooms/test/data-writes.mjs
// Account data saves: unchanged saves are skipped, and each account has an hourly cap.
import assert from 'node:assert/strict';
import { authRoutes } from '../src/auth.js';
import { pruneHits } from '../src/util.js';
import { localDB, localKV, addUser, req } from './d1-local.mjs';

const env = { DB: localDB(), SHOTS: localKV(), BASE_PATH: '/rooms', SEASON: '11', IP_SALT: 's' };
let puts = 0;
const realPut = env.SHOTS.put; env.SHOTS.put = async (...a) => { puts++; return realPut(...a); };
const ctx = (user) => ({ user, guest: 'g', base: '/rooms', setCookies: [] });
async function save(user, value) {
  const r = req('PUT', '/api/me/data/questlog', { value });
  try { return await authRoutes(r.request, env, ctx(user), r.url, '/api/me/data/questlog'); } catch (e) { if (e.status) return new Response(null, { status: e.status }); throw e; }
}
const u = addUser(env, 'Saver');
assert.equal((await save(u, { a: 1 })).status, 200);
assert.equal(puts, 1);
// Same value again: no storage write, and it doesn't count toward the cap.
assert.equal((await save(u, { a: 1 })).status, 200);
assert.equal(puts, 1);
for (let i = 2; i <= 120; i++) assert.equal((await save(u, { a: i })).status, 200, 'save ' + i);
assert.equal(puts, 120);
assert.equal((await save(u, { a: 999 })).status, 429);
assert.equal(puts, 120);
// Another account is unaffected.
assert.equal((await save(addUser(env, 'Other'), { b: 1 })).status, 200);

// Pruning drops rate-limit rows older than 3 days and keeps recent ones.
const old = Date.now() - 4 * 24 * 60 * 60 * 1000;
env.DB.raw.prepare('INSERT INTO hits (ip_hash, kind, at) VALUES (?,?,?)').run('x', 'old', old);
const before = env.DB.raw.prepare('SELECT COUNT(*) n FROM hits').get().n;
await pruneHits(env);
assert.equal(env.DB.raw.prepare("SELECT COUNT(*) n FROM hits WHERE kind = 'old'").get().n, 0);
assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM hits').get().n, before - 1, 'recent rows kept');
console.log('data writes: all checks passed');
