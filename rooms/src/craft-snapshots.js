// Crafting price snapshots. The cron fires every 5 minutes; each tick prices
// a rotating batch of craft-related item ids through the public DarkerDB
// proxy and stores ask/fair values in D1. A full sweep of ~600 items takes
// roughly an hour and stays well under the shared 60 req/min upstream cap.
const BATCH = 40;
const IDS_KEY = 'craftsnap:ids';
const IDS_AT_KEY = 'craftsnap:ids_at';
const CUR_KEY = 'craftsnap:cursor';
const PRUNE_KEY = 'craftsnap:pruned';
const IDS_TTL = 6 * 3600 * 1000;

async function jget(env, path) {
  const r = await fetch(`${env.SITE_URL}/api/ddb/${path}`);
  if (!r.ok) throw new Error(`ddb ${r.status}`);
  return r.json();
}
const bodyOf = (j) => (j && typeof j === 'object' && 'body' in j ? j.body : j);
const rowsOf = (j) => {
  const b = bodyOf(j);
  if (Array.isArray(b)) return b;
  if (b && Array.isArray(b.results)) return b.results;
  if (b && Array.isArray(b.rows)) return b.rows;
  return [];
};

// Every item id a craft touches: recipe results + materials.
async function loadCatalog(env) {
  const cached = await env.SHOTS.get(IDS_KEY);
  const at = Number(await env.SHOTS.get(IDS_AT_KEY) || 0);
  if (cached && Date.now() - at < IDS_TTL) return JSON.parse(cached);
  const mrows = rowsOf(await jget(env, 'v2/merchants?limit=50&locale=en'));
  const details = [];
  for (let i = 0; i < mrows.length; i += 6) {
    const chunk = await Promise.all(mrows.slice(i, i + 6).map(m =>
      jget(env, `v2/merchants/${encodeURIComponent(m.id)}?locale=en`).then(bodyOf).catch(() => null)));
    details.push(...chunk);
  }
  const ids = new Set();
  for (const m of details) {
    if (!m) continue;
    for (const c of m.craft || []) {
      if (c.item_id) ids.add(c.item_id);
      for (const x of c.materials || []) if (x.item_id) ids.add(x.item_id);
    }
  }
  const list = [...ids].sort();
  await env.SHOTS.put(IDS_KEY, JSON.stringify(list));
  await env.SHOTS.put(IDS_AT_KEY, String(Date.now()));
  return list;
}

export async function snapshotCraftPrices(env) {
  try {
    const ids = await loadCatalog(env);
    if (!ids.length) return;
    const cursor = Number(await env.SHOTS.get(CUR_KEY) || 0) % ids.length;
    const slice = [];
    for (let i = 0; i < BATCH && i < ids.length; i++) slice.push(ids[(cursor + i) % ids.length]);
    await env.SHOTS.put(CUR_KEY, String((cursor + slice.length) % ids.length));

    const now = Date.now();
    const rows = [];
    for (let i = 0; i < slice.length; i += 5) {
      await Promise.all(slice.slice(i, i + 5).map(async (id) => {
        try {
          const j = await jget(env, `v2/price-checks?item_id=${encodeURIComponent(id)}&locale=en`);
          const v = bodyOf(j)?.valuation;
          if (!v) return;
          const ask = v.lowest_ask > 0 ? v.lowest_ask : null;
          const fair = v.fair_value > 0 ? v.fair_value : ask;
          if (ask == null && fair == null) return;
          rows.push({ id, ask, fair, conf: v.confidence || null, sample: v.sample_size ?? null });
        } catch { /* skip failed lookups */ }
      }));
    }
    if (rows.length) {
      const stmt = env.DB.prepare(
        'INSERT OR REPLACE INTO craft_snapshots (item_id, ts, ask, fair, confidence, sample) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (let i = 0; i < rows.length; i += 100) {
        await env.DB.batch(rows.slice(i, i + 100).map(r => stmt.bind(r.id, now, r.ask, r.fair, r.conf, r.sample)));
      }
    }
    if (Date.now() - Number(await env.SHOTS.get(PRUNE_KEY) || 0) > 86400e3) {
      await env.DB.prepare('DELETE FROM craft_snapshots WHERE ts < ?').bind(now - 30 * 86400e3).run();
      await env.SHOTS.put(PRUNE_KEY, String(now));
    }
  } catch (e) {
    console.error('craft snapshots failed', e);
  }
}
