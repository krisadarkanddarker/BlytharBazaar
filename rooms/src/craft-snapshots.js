// Crafting price snapshots. The cron fires every 5 minutes; each tick prices
// a rotating batch of craft-related item ids through the public DarkerDB
// proxy and stores ask/fair values in D1. A full sweep of ~600 items takes
// roughly an hour and stays well under the shared 60 req/min upstream cap.
const BATCH = 40;
const CAT_KEY = 'craftsnap:catalog3';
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

const GOLD = 'id.item.gold_coins';
function goldPerUnit(entries, count) {
  const n = Math.max(1, count || 1);
  let gold = 0;
  for (const e of entries || []) if (e.item_id === GOLD) gold += (e.amount || 0) / n;
  return gold;
}

// Smelt/exchange recipes DarkerDB doesn't list (mirrors app/lib/crafting.ts).
// Ingot -> ore at the Armourer/Weaponsmith; silver ingot costs silver coins.
// `yield` = units per craft (iron gives 2 ingots for 3 ore).
const SMELT_RECIPES = [
  { resultId: 'id.item.iron_ingots_2001', yield: 2, materials: [{ itemId: 'id.item.iron_ores_2001', amount: 3 }] },
  { resultId: 'id.item.copper_ingots_3001', yield: 1, materials: [{ itemId: 'id.item.copper_ores_3001', amount: 3 }] },
  { resultId: 'id.item.cobalt_ingots_4001', yield: 1, materials: [{ itemId: 'id.item.cobalt_ores_4001', amount: 3 }] },
  { resultId: 'id.item.rubysilver_ingots_5001', yield: 1, materials: [{ itemId: 'id.item.rubysilver_ores_5001', amount: 3 }] },
  { resultId: 'id.item.gold_ingots_5001', yield: 1, materials: [{ itemId: 'id.item.gold_ores_5001', amount: 3 }] },
  { resultId: 'id.item.silver_ingots_5001', yield: 1, materials: [{ itemId: 'id.item.silver_coin', amount: 60 }] },
  { resultId: 'id.item.frost_stone_ingots_5001', yield: 1, materials: [{ itemId: 'id.item.frost_stone_ores_5001', amount: 3 }] },
  { resultId: 'id.item.tidestone_ingots_5001', yield: 1, materials: [{ itemId: 'id.item.tidestone_ores_5001', amount: 3 }] },
  { resultId: 'id.item.obsidian_ingots_5001', yield: 1, materials: [{ itemId: 'id.item.obsidian_ores_5001', amount: 3 }] },
];

// Every item id a craft touches: recipe results + materials. Also builds the
// recipe catalog (result, materials, merchant buy/sell gold prices) that the
// craft-alerts job uses to compute profit — stored together in KV.
async function loadCatalog(env) {
  const cached = await env.SHOTS.get(CAT_KEY);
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
  const recipes = [];
  const buy = {};
  const sell = {};
  const consider = (map, id, price) => { if (id && price > 0 && (map[id] == null || price < map[id])) map[id] = price; };
  for (const m of details) {
    if (!m) continue;
    for (const b of m.buy || []) {
      consider(buy, b.item_id, goldPerUnit(b.cost, b.item_count));
      // Gold-producing entries (15 silver -> 5 gold) set the cost item's
      // sell-back floor: the merchant converts it to coin.
      if (b.item_id === GOLD) {
        for (const x of b.cost || []) {
          if (x.item_id && x.item_id !== GOLD && (x.amount || 0) > 0) {
            consider(sell, x.item_id, (b.item_count || 1) / x.amount);
          }
        }
        continue;
      }
      // Item-for-item exchanges (Treasurer gem trades, coin pouches) carry
      // non-gold costs goldPerUnit ignores — model them as recipes so the
      // resolver sees "emerald = 1 diamond". Mirrors app/lib/crafting.ts.
      const mats = (b.cost || []).filter(x => x.item_id && x.item_id !== GOLD);
      if (b.item_id && mats.length) {
        recipes.push({
          resultId: b.item_id, merchantId: m.id, merchantName: m.name || m.id,
          yield: b.item_count || 1,
          materials: mats.map(x => ({ itemId: x.item_id, amount: x.amount || 1 })),
        });
        ids.add(b.item_id);
        for (const x of mats) ids.add(x.item_id);
      }
    }
    for (const s of m.sell_back || []) consider(sell, s.item_id, goldPerUnit(s.received, s.item_count));
    for (const c of m.craft || []) {
      if (c.item_id) ids.add(c.item_id);
      const materials = (c.materials || []).map(x => {
        if (x.item_id) ids.add(x.item_id);
        return { itemId: x.item_id, amount: x.amount || 1 };
      });
      recipes.push({ resultId: c.item_id, merchantId: m.id, merchantName: m.name || m.id, materials });
    }
  }
  for (const s of SMELT_RECIPES) {
    recipes.push({ resultId: s.resultId, merchantId: 'id.merchant.armourer', merchantName: 'Armourer / Weaponsmith', materials: s.materials, yield: s.yield });
    ids.add(s.resultId);
    for (const m of s.materials) ids.add(m.itemId);
  }
  const list = [...ids].sort();
  const cat = { ids: list, recipes, buy, sell };
  await env.SHOTS.put(CAT_KEY, JSON.stringify(cat));
  await env.SHOTS.put(IDS_AT_KEY, String(Date.now()));
  return cat;
}

// Cached catalog for other cron jobs (craft alerts). Returns null until the
// first snapshot run has built it.
export async function getCraftCatalog(env) {
  const raw = await env.SHOTS.get(CAT_KEY);
  return raw ? JSON.parse(raw) : null;
}

export async function snapshotCraftPrices(env) {
  try {
    const cat = await loadCatalog(env);
    const ids = cat.ids || [];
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
