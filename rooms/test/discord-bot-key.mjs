// Run: node rooms/test/discord-bot-key.mjs
// Bot-only Discord endpoints must refuse calls without DISCORD_FEED_KEY.
import assert from 'node:assert/strict';
import { discordRoutes } from '../src/discord.js';

const KEY = 'test-bot-key-1234567890';
const writes = [];
// Tiny stand-in for D1: a valid link code for user U1, no existing Discord owner.
const DB = {
  prepare(sql) {
    const stmt = {
      args: [],
      bind(...a) { stmt.args = a; return stmt; },
      async first() {
        if (/FROM hits/.test(sql)) return { n: 0 };
        if (/FROM discord_link_codes/.test(sql)) return { user_id: 'U1' };
        if (/SELECT id FROM users WHERE discord_id/.test(sql)) return null;
        if (/SELECT display_name FROM users/.test(sql)) return { display_name: 'Tester' };
        return null;
      },
      async all() { return { results: [] }; },
      async run() { if (/^\s*(UPDATE|DELETE|INSERT INTO discord)/.test(sql)) writes.push(sql); return { meta: { changes: 1 } }; },
    };
    return stmt;
  },
};
const env = { DISCORD_FEED_KEY: KEY, DB };
const ctx = { user: null };

async function call(method, path, { query = '', headers = {}, body } = {}) {
  const url = new URL(`https://blytharbazaar.com/rooms${path}${query}`);
  const req = new Request(url, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return discordRoutes(req, env, ctx, url, path);
}

const linkBody = { code: 'ABCDEF', discord_id: '123456789012345678', discord_name: 'someone' };

// No key: refused, nothing written.
let r = await call('POST', '/api/discord/link', { body: linkBody });
assert.equal(r.status, 404);
assert.equal(writes.filter((w) => /UPDATE users SET discord_id/.test(w)).length, 0);

// Wrong key (same length and different length): refused.
r = await call('POST', '/api/discord/link', { query: '?key=' + 'x'.repeat(KEY.length), body: linkBody });
assert.equal(r.status, 404);
r = await call('POST', '/api/discord/link', { query: '?key=short', body: linkBody });
assert.equal(r.status, 404);

// Right key in the query (how the bot calls the other endpoints): works.
r = await call('POST', '/api/discord/link', { query: '?key=' + KEY, body: linkBody });
assert.equal(r.status, 200, await r.clone().text());
assert.equal(writes.filter((w) => /UPDATE users SET discord_id/.test(w)).length, 1);

// Right key in a header: works too.
r = await call('POST', '/api/discord/link', { headers: { 'x-bot-key': KEY }, body: linkBody });
assert.equal(r.status, 200);

// The other bot endpoints still take the key and still refuse without it.
for (const [m, p, body] of [['GET', '/api/discord/feed'], ['GET', '/api/discord/linked'], ['POST', '/api/discord/verify', { discord_id: '123456789012345678' }]]) {
  assert.equal((await call(m, p, { body })).status, 404, `${p} without key`);
  assert.equal((await call(m, p, { query: '?key=' + KEY, body })).status, 200, `${p} with key`);
}

// No key configured on the Worker: everything bot-only is closed.
env.DISCORD_FEED_KEY = '';
assert.equal((await call('POST', '/api/discord/link', { query: '?key=', body: linkBody })).status, 404);

console.log('discord bot key: all checks passed');
