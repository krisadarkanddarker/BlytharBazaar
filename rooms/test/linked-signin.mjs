// Run: node rooms/test/linked-signin.mjs
// Discord and Google linked to one account open that same account from any device.
import assert from 'node:assert/strict';
import { authRoutes } from '../src/auth.js';
import { localDB, localKV, req } from './d1-local.mjs';

const env = { DB: localDB(), SHOTS: localKV(), BASE_PATH: '/rooms', SEASON: '11', IP_SALT: 's', SITE_URL: 'https://blytharbazaar.com',
  GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', DISCORD_CLIENT_ID: 'did', DISCORD_CLIENT_SECRET: 'dsecret', DISCORD_MOCK: '1' };
const db = env.DB.raw;
// Stand-in for Google's token and userinfo endpoints.
let googleUser = null;
globalThis.fetch = async (u) => {
  const url = String(u);
  if (url.startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 't' }));
  if (url.startsWith('https://openidconnect.googleapis.com/v1/userinfo')) return new Response(JSON.stringify(googleUser));
  throw new Error('unexpected fetch ' + url);
};
const userRow = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
async function call(user, path, cookieHeader) {
  const r = req('GET', path);
  if (cookieHeader) r.request.headers.set('cookie', cookieHeader);
  const ctx = { user, guest: 'g', base: '/rooms', setCookies: [] };
  const res = await authRoutes(r.request, env, ctx, r.url, path.split('?')[0]);
  return { res, ctx };
}
// Runs the provider's round trip (start, then callback) and returns who ended up signed in.
async function signIn(user, prov, code, link = false) {
  const start = await call(user, `/auth/${prov}${link ? '?link=1' : ''}`);
  const c = start.ctx.setCookies.find((x) => x.startsWith('rb_oauth='));
  const val = decodeURIComponent(c.split(';')[0].slice('rb_oauth='.length));
  const state = val.split('.')[1];
  const cb = await call(user, `/auth/${prov}/callback?state=${state}&code=${encodeURIComponent(code)}`, `rb_oauth=${encodeURIComponent(val)}`);
  const sess = cb.ctx.setCookies.find((x) => x.startsWith('rb_session=') && !x.startsWith('rb_session=;'));
  const newest = db.prepare('SELECT user_id FROM sessions ORDER BY created_at DESC, rowid DESC LIMIT 1').get();
  return { status: cb.res.status, signedInAs: sess ? newest?.user_id : null };
}

// 1. Someone signs up with Discord first.
const first = await signIn(null, 'discord', 'mock.111.krisa');
assert.equal(first.status, 302);
const A = first.signedInAs;
assert.ok(A);
// 2. On their account page they connect Google.
googleUser = { sub: 'g-krisa', email: 'krisa@example.com', email_verified: true, given_name: 'Krisa' };
const linked = await signIn(userRow(A), 'google', 'code1', true);
assert.equal(linked.status, 302);
assert.equal(userRow(A).google_sub, 'g-krisa');
assert.equal(userRow(A).email, 'krisa@example.com');
// 3. On a new device, Google sign-in opens the same account, and so does Discord.
assert.equal((await signIn(null, 'google', 'code2')).signedInAs, A);
assert.equal((await signIn(null, 'discord', 'mock.111.krisa')).signedInAs, A);
assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 1, 'no second account was made');

// 4. A Google account already used by another account can't be linked.
googleUser = { sub: 'g-other', email: 'other@example.com', email_verified: true, given_name: 'Other' };
const B = (await signIn(null, 'google', 'code3')).signedInAs;
assert.notEqual(B, A);
googleUser = { sub: 'g-other', email: 'other@example.com', email_verified: true };
assert.equal((await signIn(userRow(A), 'google', 'code4', true)).status, 409);
assert.equal(userRow(A).google_sub, 'g-krisa');

// 5. Google-first account connects Discord, then Discord on a new device opens it.
const C = (await signIn(null, 'google', 'code5')).signedInAs; // still g-other -> B
assert.equal(C, B);
await signIn(userRow(B), 'discord', 'mock.222.other', true);
assert.equal((await signIn(null, 'discord', 'mock.222.other')).signedInAs, B);
console.log('linked sign-in: all checks passed');
