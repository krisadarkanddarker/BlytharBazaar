import { NextRequest, NextResponse } from 'next/server';

const API_KEY = process.env.DARKERDB_API_KEY || '';
const API_VERSION = '2026-08-21';
const BASE = process.env.DARKERDB_BASE_URL || 'https://api.darkerdb.com';
const UPSTREAM_TIMEOUT_MS = 10000;

// The API key is shared by every visitor and the live endpoints allow only
// 60 requests per 60 seconds, so successful responses are cached briefly
// (per server instance) and identical in-flight requests share one fetch.
function ttlSeconds(path: string): number {
  if (path.startsWith('v2/trades/chat')) return 4;
  if (path.startsWith('v2/market')) return 10;
  if (path.startsWith('v2/price-checks')) return 30;
  if (path.startsWith('v2/patches')) return 300;
  // Game data (items, classes, perks, spells, skills, character skins...) changes only with patches
  return 600;
}

type Cached = { at: number; status: number; type: string; body: ArrayBuffer };
const cache = new Map<string, Cached>();
const inflight = new Map<string, Promise<Cached>>();
const MAX_ENTRIES = 300;

async function fetchUpstream(url: string): Promise<Cached> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'X-API-Key': API_KEY, 'X-API-Version': API_VERSION },
      signal: ctrl.signal,
    });
    return {
      at: Date.now(),
      status: res.status,
      type: res.headers.get('content-type') || 'application/json',
      body: await res.arrayBuffer(),
    };
  } finally {
    clearTimeout(timer);
  }
}

// Only the DarkerDB resources this site reads are passed through, so the shared
// key can't be spent on anything else.
const ALLOWED = new Set([
  'attributes', 'character_skins', 'classes', 'containers', 'items', 'maps', 'market',
  'merchants', 'modules', 'monsters', 'patches', 'perks', 'population', 'price-checks',
  'quests', 'search', 'shrines', 'spawners', 'spells', 'trades',
]);
const SEGMENT = /^[A-Za-z0-9_.:\-]+$/;
const MAX_PARAMS = 30;
const MAX_QUERY = 1500;
const MAX_LIMIT = 200;

function bad(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: { 'cache-control': 'no-store' } });
}

// Same request, same cache entry: parameters sorted, empty ones dropped.
function normalizedQuery(sp: URLSearchParams): string | null {
  const entries = [...sp.entries()].filter(([k, v]) => k && v !== '');
  if (entries.length > MAX_PARAMS) return null;
  for (const [k, v] of entries) {
    if (k === 'limit' && !(/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_LIMIT)) return null;
  }
  entries.sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  const q = new URLSearchParams(entries).toString();
  if (q.length > MAX_QUERY) return null;
  return q ? `?${q}` : '';
}

// Cloudflare's edge cache is shared by every server instance in a location,
// unlike the in-memory map above. Not available when running locally.
function edgeCache(): Cache | null {
  const c = (globalThis as any).caches;
  return c && c.default ? (c.default as Cache) : null;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  // Other websites can't run their visitors' browsers against this proxy.
  if (req.headers.get('sec-fetch-site') === 'cross-site') return bad(403, 'Not available');

  const { path } = await params;
  if (path.length < 2 || path[0] !== 'v2' || !ALLOWED.has(path[1]) || path.length > 8
      || path.some(seg => !SEGMENT.test(seg) || seg === '.' || seg === '..')) {
    return bad(404, 'Not available');
  }
  const query = normalizedQuery(req.nextUrl.searchParams);
  if (query === null) return bad(400, 'Bad query');

  const joined = path.join('/');
  const url = `${BASE}/${joined}${query}`;
  const ttlSec = ttlSeconds(joined);
  const ttl = ttlSec * 1000;

  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) {
    return new NextResponse(hit.body, { status: hit.status, headers: { 'content-type': hit.type, 'x-cache': 'hit' } });
  }

  const edge = edgeCache();
  const edgeKey = new Request(`${req.nextUrl.origin}/api/ddb-cache/${joined}${query}`);
  if (edge) {
    try {
      const m = await edge.match(edgeKey);
      if (m) {
        const body = await m.arrayBuffer();
        const type = m.headers.get('content-type') || 'application/json';
        if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
        cache.set(url, { at: Date.now(), status: 200, type, body });
        return new NextResponse(body, { status: 200, headers: { 'content-type': type, 'x-cache': 'edge' } });
      }
    } catch { /* fall through to upstream */ }
  }

  try {
    let pending = inflight.get(url);
    if (!pending) {
      pending = fetchUpstream(url).finally(() => inflight.delete(url));
      inflight.set(url, pending);
    }
    const out = await pending;
    if (out.status === 200) {
      if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
      cache.set(url, out);
      if (edge) {
        await edge.put(edgeKey, new Response(out.body.slice(0), {
          headers: { 'content-type': out.type, 'cache-control': `public, max-age=${ttlSec}` },
        })).catch(() => {});
      }
    }
    return new NextResponse(out.body, { status: out.status, headers: { 'content-type': out.type, 'x-cache': 'miss' } });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'AbortError';
    // On a timeout or failure, serve a slightly stale copy rather than nothing
    if (hit) return new NextResponse(hit.body, { status: hit.status, headers: { 'content-type': hit.type, 'x-cache': 'stale' } });
    return NextResponse.json(
      { error: timedOut ? 'Upstream timed out' : 'Upstream fetch failed' },
      { status: timedOut ? 504 : 502 },
    );
  }
}
