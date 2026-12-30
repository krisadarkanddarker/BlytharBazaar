// Run: node rooms/test/friend-accept.mjs
// Only the person who received a friend request can accept it.
import assert from 'node:assert/strict';
import { communityRoutes } from '../src/community.js';
import { localDB, localKV, addUser, req } from './d1-local.mjs';

const env = { DB: localDB(), SHOTS: localKV(), BASE_PATH: '/rooms', SEASON: '11' };
const alice = addUser(env, 'Alice'), mallory = addUser(env, 'Mallory');
const as = (user) => ({ user, guest: 'g', base: '/rooms', setCookies: [] });
// Thrown UserErrors become responses in index.js; do the same here.
const call = async (user, method, path, body) => {
  const r = req(method, path, body);
  try { return await communityRoutes(r.request, env, as(user), r.url, path); } catch (e) { if (e.status) return new Response(null, { status: e.status }); throw e; }
};
const friendsOf = async (user) => (await (await call(user, 'GET', '/api/friends')).json()).friends.map((f) => f.id);

// Mallory asks Alice, then tries to accept her own request.
assert.equal((await call(mallory, 'POST', '/api/friends/requests', { name: 'Alice' })).status, 200);
assert.equal((await call(mallory, 'POST', `/api/friends/${alice.id}/accept`, {})).status, 404);
assert.deepEqual(await friendsOf(alice), []);
assert.equal((await call(mallory, 'POST', `/api/friends/${alice.id}/messages`, { text: 'hi' })).status, 403);

// Alice accepts: both are friends and messages work.
assert.equal((await call(alice, 'POST', `/api/friends/${mallory.id}/accept`, {})).status, 200);
assert.deepEqual(await friendsOf(alice), [mallory.id]);
assert.deepEqual(await friendsOf(mallory), [alice.id]);
assert.equal((await call(mallory, 'POST', `/api/friends/${alice.id}/messages`, { text: 'hi' })).status, 201);

console.log('friend accept: all checks passed');
