// Run: node rooms/test/abuse-limits.mjs
// Per-account caps on report evidence, kit publishing/editing and friend requests.
import assert from 'node:assert/strict';
import { communityRoutes } from '../src/community.js';
import { socialRoutes } from '../src/social.js';
import { localDB, localKV, addUser, req } from './d1-local.mjs';

const env = { DB: localDB(), SHOTS: localKV(), BASE_PATH: '/rooms', SEASON: '11', IP_SALT: 's' };
const ctx = (user) => ({ user, guest: 'guest-' + (user?.id || 'anon'), base: '/rooms', setCookies: [] });
let ipN = 0;
async function call(routes, user, method, path, body, headers) {
  const r = req(method, path, body, '10.0.' + Math.floor(ipN / 250) + '.' + (ipN++ % 250)); // new network each call: only account caps apply
  if (headers) for (const [k, v] of Object.entries(headers)) r.request.headers.set(k, v);
  try { return await routes(r.request, env, ctx(user), r.url, path); } catch (e) { if (e.status) return new Response(null, { status: e.status }); throw e; }
}
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])], 'shot.png', { type: 'image/png' });
const report = (withFile) => { const f = new FormData(); f.set('type', 'Spam'); f.set('details', 'test'); if (withFile) f.append('evidence', png()); return f; };

// Reports: guests can report in writing but not attach files.
assert.equal((await call(socialRoutes, null, 'POST', '/api/reports', report(false))).status, 201);
assert.equal((await call(socialRoutes, null, 'POST', '/api/reports', report(true))).status, 401);
assert.equal((await call(socialRoutes, null, 'POST', '/api/reports', report(false), { 'content-length': String(5 * 1024 * 1024) })).status, 401);
// Signed in: 5 reports with files a day, then files are refused but written reports still go.
const carol = addUser(env, 'Carol');
for (let i = 0; i < 5; i++) assert.equal((await call(socialRoutes, carol, 'POST', '/api/reports', report(true))).status, 201, 'evidence report ' + i);
assert.equal((await call(socialRoutes, carol, 'POST', '/api/reports', report(true))).status, 429);
assert.equal((await call(socialRoutes, carol, 'POST', '/api/reports', report(false))).status, 201);

// Kits: 10 publishes an hour per account, whatever network it comes from.
const dave = addUser(env, 'Dave');
let last;
for (let i = 0; i < 10; i++) { last = await call(communityRoutes, dave, 'POST', '/api/kits', { name: 'Kit ' + i, payload: 'p' }); assert.equal(last.status, 201, 'publish ' + i); }
assert.equal((await call(communityRoutes, dave, 'POST', '/api/kits', { name: 'Kit 11', payload: 'p' })).status, 429);
const kitId = (await last.json()).id;
for (let i = 0; i < 60; i++) assert.equal((await call(communityRoutes, dave, 'PUT', '/api/kits/' + kitId, { name: 'Edit ' + i, payload: 'p' })).status, 200, 'edit ' + i);
assert.equal((await call(communityRoutes, dave, 'PUT', '/api/kits/' + kitId, { name: 'Edit 61', payload: 'p' })).status, 429);
// Another account isn't affected.
assert.equal((await call(communityRoutes, carol, 'POST', '/api/kits', { name: 'Carol kit', payload: 'p' })).status, 201);

// Friend requests: 30 an hour per account.
const erin = addUser(env, 'Erin');
for (let i = 0; i < 30; i++) { addUser(env, 'Target' + i); assert.equal((await call(communityRoutes, erin, 'POST', '/api/friends/requests', { name: 'Target' + i })).status, 200, 'request ' + i); }
addUser(env, 'Target30');
assert.equal((await call(communityRoutes, erin, 'POST', '/api/friends/requests', { name: 'Target30' })).status, 429);

console.log('abuse limits: all checks passed');
