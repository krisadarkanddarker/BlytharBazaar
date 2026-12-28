// Test helpers: an in-memory D1 stand-in (node:sqlite, Node 22.5+) with every
// migration applied, and a Map-backed KV. Enough for route-level tests.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MIGRATIONS = new URL('../migrations/', import.meta.url).pathname;

export function localDB() {
  const db = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) db.exec(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'));
  const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a.map(norm)),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}

export function localKV() {
  const m = new Map();
  return {
    m,
    get: async (k) => m.get(k)?.value ?? null,
    getWithMetadata: async (k) => m.get(k) || { value: null, metadata: null },
    put: async (k, value, o) => { m.set(k, { value, metadata: o?.metadata }); },
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }),
  };
}

// A signed-in user row, shaped like what currentUser() puts on ctx.user.
export function addUser(env, name) {
  const id = 'U' + crypto.randomBytes(6).toString('hex');
  env.DB.raw.prepare('INSERT INTO users (id, display_name, created_at) VALUES (?,?,?)').run(id, name, Date.now());
  return { id, display_name: name };
}

export function req(method, path, body, ip = '1.2.3.4') {
  const url = new URL('https://blytharbazaar.com/rooms' + path);
  const init = { method, headers: { 'cf-connecting-ip': ip } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  return { request: new Request(url, init), url, path };
}
