// Crafting data layer: merchant catalog -> recipes + price maps.
// All data comes from DarkerDB through /api/ddb (server-cached 10 min).

/* eslint-disable @typescript-eslint/no-explicit-any */

export type Mat = { itemId: string; name: string; amount: number; icon?: string };
export type Recipe = {
  key: string;
  resultId: string;
  resultName: string;
  resultIcon?: string;
  merchantId: string;
  merchantName: string;
  materials: Mat[];
  yield?: number; // units produced per craft (default 1)
};
export type PriceMaps = {
  // gold per single item, best (lowest) merchant buy price across all merchants
  buy: Map<string, number>;
  // gold per single item the merchant pays you (sell-back), best across merchants
  sell: Map<string, number>;
  // who sells/buys for display
  buyAt: Map<string, string>;
  sellAt: Map<string, string>;
};

async function ddb(path: string): Promise<any> {
  const r = await fetch(`/api/ddb/${path}`);
  if (!r.ok) throw new Error(`DarkerDB returned ${r.status}`);
  return r.json();
}
const bodyOf = (j: any) => (j && typeof j === 'object' && 'body' in j ? j.body : j);
const rowsOf = (j: any): any[] => {
  const b = bodyOf(j);
  if (Array.isArray(b)) return b;
  if (b && Array.isArray(b.results)) return b.results;
  if (b && Array.isArray(b.rows)) return b.rows;
  return [];
};

const GOLD = 'id.item.gold_coins';

// Smelt/exchange recipes DarkerDB doesn't list: ingots are made by handing
// ore to the Armourer or Weaponsmith (silver coins for silver ingots).
// Without these, every ingot-based craft prices ingots at raw market ask —
// hugely inflating costs (francisca axes etc.). Ratios per the DaD wiki;
// iron yields 2 ingots per 3 ore, everything else is 3 ore -> 1 ingot.
const SMELT_RECIPES: { resultId: string; resultName: string; mats: [string, string, number][]; yield: number }[] = [
  { resultId: 'id.item.iron_ingots_2001', resultName: 'Iron Ingot', yield: 2, mats: [['id.item.iron_ores_2001', 'Iron Ore', 3]] },
  { resultId: 'id.item.copper_ingots_3001', resultName: 'Copper Ingot', yield: 1, mats: [['id.item.copper_ores_3001', 'Copper Ore', 3]] },
  { resultId: 'id.item.cobalt_ingots_4001', resultName: 'Cobalt Ingot', yield: 1, mats: [['id.item.cobalt_ores_4001', 'Cobalt Ore', 3]] },
  { resultId: 'id.item.rubysilver_ingots_5001', resultName: 'Rubysilver Ingot', yield: 1, mats: [['id.item.rubysilver_ores_5001', 'Rubysilver Ore', 3]] },
  { resultId: 'id.item.gold_ingots_5001', resultName: 'Gold Ingot', yield: 1, mats: [['id.item.gold_ores_5001', 'Gold Ore', 3]] },
  { resultId: 'id.item.silver_ingots_5001', resultName: 'Silver Ingot', yield: 1, mats: [['id.item.silver_coin', 'Silver Coin', 60]] },
  { resultId: 'id.item.frost_stone_ingots_5001', resultName: 'Froststone Ingot', yield: 1, mats: [['id.item.frost_stone_ores_5001', 'Froststone Ore', 3]] },
  { resultId: 'id.item.tidestone_ingots_5001', resultName: 'Tidestone Ingot', yield: 1, mats: [['id.item.tidestone_ores_5001', 'Tidestone Ore', 3]] },
  { resultId: 'id.item.obsidian_ingots_5001', resultName: 'Obsidian Ingot', yield: 1, mats: [['id.item.obsidian_ores_5001', 'Obsidian Ore', 3]] },
];

// Sum gold paid/received per unit. Non-gold costs are ignored for v1 pricing
// but kept so the UI can warn "plus special cost".
function goldPerUnit(entries: any[] | undefined, count: number): { gold: number; extra: string[] } {
  const n = Math.max(1, count || 1);
  let gold = 0;
  const extra: string[] = [];
  for (const e of entries || []) {
    const amt = (e.amount || 0) / n;
    if (e.item_id === GOLD) gold += amt;
    else extra.push(`${e.name || e.item_id} ×${Math.round(amt * 100) / 100}`);
  }
  return { gold, extra };
}

let catalogPromise: Promise<{ recipes: Recipe[]; prices: PriceMaps; byResult: Map<string, Recipe[]> }> | null = null;

export function loadCraftCatalog() {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const mrows = rowsOf(await ddb('v2/merchants?limit=50&locale=en'));
      const details = await Promise.all(
        mrows.map(m =>
          ddb(`v2/merchants/${encodeURIComponent(m.id)}?locale=en`)
            .then(j => bodyOf(j))
            .catch(() => null),
        ),
      );
      const recipes: Recipe[] = [];
      const buy = new Map<string, number>();
      const sell = new Map<string, number>();
      const buyAt = new Map<string, string>();
      const sellAt = new Map<string, string>();
      const consider = (map: Map<string, number>, at: Map<string, string>, id: string, price: number, who: string) => {
        if (!id || price <= 0) return;
        const cur = map.get(id);
        if (cur == null || price < cur) { map.set(id, price); at.set(id, who); }
      };
      for (const m of details) {
        if (!m) continue;
        for (const b of m.buy || []) {
          const p = goldPerUnit(b.cost, b.item_count);
          consider(buy, buyAt, b.item_id, p.gold, m.name || m.id);
          // Gold-producing entries (15 silver -> 5 gold) set the cost
          // item's sell-back floor: the merchant converts it to coin.
          if (b.item_id === GOLD) {
            for (const x of b.cost || []) {
              if (x.item_id && x.item_id !== GOLD && (x.amount || 0) > 0) {
                consider(sell, sellAt, x.item_id, (b.item_count || 1) / x.amount, `${m.name || m.id} (exchange)`);
              }
            }
            continue;
          }
          // Item-for-item exchanges (Treasurer: diamond -> emerald/ruby/
          // sapphire, gold -> coin purse/pouch) carry non-gold costs that
          // goldPerUnit ignores. Model them as recipes so cost resolution
          // sees "emerald = 1 diamond" instead of dropping the exchange.
          const mats = (b.cost || []).filter((x: any) => x.item_id && x.item_id !== GOLD);
          if (b.item_id && mats.length) {
            recipes.push({
              key: `exch:${m.id}:${b.item_id}`,
              resultId: b.item_id,
              resultName: b.name || b.item_id,
              resultIcon: b.icon_url,
              merchantId: m.id,
              merchantName: m.name || m.id,
              yield: b.item_count || 1,
              materials: mats.map((x: any) => ({ itemId: x.item_id, name: x.name || x.item_id, amount: x.amount || 1, icon: x.icon_url })),
            });
          }
        }
        for (const s of m.sell_back || []) {
          const p = goldPerUnit(s.received, s.item_count);
          consider(sell, sellAt, s.item_id, p.gold, m.name || m.id);
        }
        for (const c of m.craft || []) {
          recipes.push({
            key: `${m.id}:${c.item_id}`,
            resultId: c.item_id,
            resultName: c.name || c.item_id,
            resultIcon: c.icon_url,
            merchantId: m.id,
            merchantName: m.name || m.id,
            materials: (c.materials || []).map((x: any) => ({
              itemId: x.item_id, name: x.name || x.item_id, amount: x.amount || 1, icon: x.icon_url,
            })),
          });
        }
      }
      for (const s of SMELT_RECIPES) {
        recipes.push({
          key: `smelt:${s.resultId}`,
          resultId: s.resultId,
          resultName: s.resultName,
          merchantId: 'id.merchant.armourer',
          merchantName: 'Armourer / Weaponsmith',
          yield: s.yield,
          materials: s.mats.map(([itemId, name, amount]) => ({ itemId, name, amount })),
        });
      }
      const byResult = new Map<string, Recipe[]>();
      for (const r of recipes) {
        const l = byResult.get(r.resultId) || [];
        l.push(r);
        byResult.set(r.resultId, l);
      }
      return { recipes, prices: { buy, sell, buyAt, sellAt }, byResult };
    })();
  }
  return catalogPromise;
}

// Watched craft item ids + profit history, persisted locally and synced to the
// account (so the cron worker can send craft alerts).
// Legacy keys were `${merchantId}:${itemId}` — migrate to the bare item id.
export const WATCH_KEY = 'bb_watched_crafts';
export function loadWatchedCrafts(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const v = JSON.parse(localStorage.getItem(WATCH_KEY) || '[]');
    if (!Array.isArray(v)) return [];
    const out = v.map((k: string) => (typeof k === 'string' && k.includes(':') ? k.slice(k.indexOf(':') + 1) : k));
    return [...new Set(out)];
  } catch { return []; }
}

const CRAFT_DATA_API = '/rooms/api/me/data/craftwatch';
let craftSynced = false;

function pushCraftWatches(keys: string[]) {
  fetch(CRAFT_DATA_API, {
    method: 'PUT', credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: keys }),
  }).catch(() => { /* offline or signed out */ });
}

// Call once per page load. Signed-in users get their account copy merged with
// local watches (union — watches are additive); guests stay local-only.
export async function syncCraftWatches() {
  if (craftSynced || typeof window === 'undefined') return;
  craftSynced = true;
  try {
    const { getMe } = await import('./account');
    const me = await getMe();
    if (!me) return;
    const r = await fetch(CRAFT_DATA_API, { credentials: 'include' });
    if (!r.ok) return;
    const d = await r.json();
    const remote: string[] | null = Array.isArray(d.value) ? d.value.filter((x: any) => typeof x === 'string') : null;
    const local = loadWatchedCrafts();
    if (remote && remote.length) {
      const merged = [...new Set([...remote, ...local])];
      if (JSON.stringify(merged) !== JSON.stringify(remote)) pushCraftWatches(merged);
      if (JSON.stringify(merged) !== JSON.stringify(local)) {
        try { localStorage.setItem(WATCH_KEY, JSON.stringify(merged)); } catch { /* ignore */ }
        window.dispatchEvent(new Event('craft-watch-changed'));
      }
    } else if (local.length) {
      pushCraftWatches(local);
    }
  } catch { /* offline */ }
}

export function saveWatchedCrafts(keys: string[]) {
  try { localStorage.setItem(WATCH_KEY, JSON.stringify(keys)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('craft-watch-changed'));
  import('./account').then(({ getMe }) => getMe()).then(me => { if (me) pushCraftWatches(keys); }).catch(() => {});
}

const HIST_KEY = 'bb_craft_history';
export function loadCraftHistory(): Record<string, { t: number; p: number }[]> {
  try { if (typeof localStorage === 'undefined') return {}; return JSON.parse(localStorage.getItem(HIST_KEY) || '{}'); } catch { return {}; }
}
export function pushCraftHistory(key: string, profit: number) {
  try {
    const h = loadCraftHistory();
    const arr = h[key] || [];
    const last = arr[arr.length - 1];
    const now = Date.now();
    if (last && now - last.t < 60_000 && last.p === profit) return;
    arr.push({ t: now, p: profit });
    h[key] = arr.slice(-90);
    localStorage.setItem(HIST_KEY, JSON.stringify(h));
  } catch { /* ignore */ }
}

// Market pricing via price-checks (cached upstream). `fair` is DarkerDB's
// comparable-sales estimate (median-like); `ask` is the lowest live listing.
export type MarketInfo = {
  ask: number | null;
  fair: number | null;
  low?: number | null;
  high?: number | null;
  confidence?: string;
  sample?: number;
  basis?: string;
  rarity?: string;
};

const marketCache = new Map<string, Promise<MarketInfo | null>>();
export function marketInfo(itemId: string): Promise<MarketInfo | null> {
  let p = marketCache.get(itemId);
  if (!p) {
    p = ddb(`v2/price-checks?item_id=${encodeURIComponent(itemId)}&locale=en`)
      .then(j => {
        const b = bodyOf(j);
        const v = b?.valuation;
        if (!v) return null;
        const num = (x: any) => (typeof x === 'number' && x > 0 ? x : null);
        const ask = num(v.lowest_ask);
        const fair = num(v.fair_value) ?? ask;
        if (ask == null && fair == null) return { ask: null, fair: null, rarity: b?.item?.rarity || undefined };
        return {
          ask, fair,
          low: num(v.low), high: num(v.high),
          confidence: v.confidence || undefined,
          sample: typeof v.sample_size === 'number' ? v.sample_size : undefined,
          basis: v.basis || undefined,
          rarity: b?.item?.rarity || undefined,
        };
      })
      .catch(() => null);
    marketCache.set(itemId, p);
  }
  return p;
}
// Back-compat: single number = fair value.
export function marketValue(itemId: string): Promise<number | null> {
  return marketInfo(itemId).then(m => m?.fair ?? null);
}

// Bulk market pricing with a localStorage cache (~30 min TTL) so repeat visits
// and the home ticker don't re-hit the rate-limited upstream.
const MKT_KEY = 'bb_craft_market_v2';
const MKT_TTL = 30 * 60_000;
type MktStore = { ts: number; data: Record<string, [number | null, number | null, string?, string?, number?]> };
function loadMktStore(): MktStore {
  try { if (typeof localStorage === 'undefined') return { ts: 0, data: {} }; const s = JSON.parse(localStorage.getItem(MKT_KEY) || '{}'); return { ts: s.ts || 0, data: s.data || {} }; } catch { return { ts: 0, data: {} }; }
}
function saveMktStore(s: MktStore) {
  try { localStorage.setItem(MKT_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

// Fetch market info for many items, 6 at a time, reporting progress.
// `costOf` picks which field counts as acquisition cost (ask, falling back to fair).
export async function loadMarketPrices(
  ids: string[],
  onProgress?: (done: number, total: number, partial: Map<string, MarketInfo>) => void,
): Promise<Map<string, MarketInfo>> {
  const out = new Map<string, MarketInfo>();
  const store = loadMktStore();
  const fresh = Date.now() - store.ts < MKT_TTL;
  const queue = [...new Set(ids)].filter(id => {
    if (fresh && store.data[id]) {
      const [ask, fair, rarity, confidence, sample] = store.data[id];
      out.set(id, { ask, fair, rarity, confidence, sample });
      return false;
    }
    return true;
  });
  const total = queue.length;
  let done = 0;
  let sinceReport = 0;
  const report = () => onProgress?.(done, total, new Map(out));
  report();
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift()!;
      const info = await marketInfo(id);
      if (info) {
        out.set(id, info);
        store.data[id] = [info.ask, info.fair, info.rarity, info.confidence, info.sample];
      }
      done++;
      sinceReport++;
      if (sinceReport >= 15) { sinceReport = 0; report(); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker(), worker(), worker(), worker(), worker()]);
  store.ts = Date.now();
  saveMktStore(store);
  report();
  return out;
}

// Cost/value maps built from everything in the localStorage cache (any age) —
// used so craft-cost recursion sees market prices fetched by any page visit.
export function cachedMarketMaps(): { cost: Map<string, number>; fair: Map<string, number> } {
  const infos = cachedMarketInfos();
  return { cost: marketCostMap(infos), fair: marketFairMap(infos) };
}

// Full MarketInfo for every cached item (any age) — keeps rarity/confidence.
export function cachedMarketInfos(): Map<string, MarketInfo> {
  const store = loadMktStore();
  const infos = new Map<string, MarketInfo>();
  for (const [id, [ask, fair, rarity, confidence, sample]] of Object.entries(store.data)) {
    infos.set(id, { ask, fair, rarity, confidence, sample });
  }
  return infos;
}

// All item ids a catalog touches (results + materials).
export function catalogItemIds(cat: { recipes: Recipe[] }): string[] {
  const s = new Set<string>();
  for (const r of cat.recipes) {
    s.add(r.resultId);
    for (const m of r.materials) s.add(m.itemId);
  }
  return [...s];
}

export type CostMaps = {
  // resolved acquisition cost per item (gold/unit): min(market ask-ish, merchant buy, craft cost)
  unit: Map<string, number>;
  // where the cost came from, for display
  src: Map<string, string>;
  unknown: Set<string>;
};

// Derive per-item maps from MarketInfo: cost = fair value (comparable-sales
// average — lowest ask underprices rolled gear), value = fair value.
export function marketCostMap(infos: Map<string, MarketInfo>): Map<string, number> {
  const m = new Map<string, number>();
  for (const [id, i] of infos) { const c = i.fair ?? i.ask; if (c != null) m.set(id, c); }
  return m;
}
export function marketFairMap(infos: Map<string, MarketInfo>): Map<string, number> {
  const m = new Map<string, number>();
  for (const [id, i] of infos) { const v = i.fair ?? i.ask; if (v != null) m.set(id, v); }
  return m;
}

// Cheapest way to obtain one unit of `itemId`, recursively allowing crafted
// intermediates. `market` optionally supplies live buy costs (lowest ask);
// merchant prices and recipes come from the catalog. Depth-limited vs cycles.
export function craftCosts(
  catalog: { recipes: Recipe[]; prices: PriceMaps; byResult: Map<string, Recipe[]> },
  market?: Map<string, number>,
): CostMaps {
  const unit = new Map<string, number>();
  const src = new Map<string, string>();
  const unknown = new Set<string>();
  const byResult = catalog.byResult;
  // Gold coins are a craft material but have no market listing — 1 coin = 1g.
  unit.set(GOLD, 1);
  src.set(GOLD, 'gold');

  const cost = (id: string, depth: number): number | null => {
    if (unit.has(id)) return unit.get(id)!;
    if (depth > 6 || unknown.has(id)) return null;
    const opts: { v: number; s: string }[] = [];
    const mv = market?.get(id);
    if (mv != null && mv > 0) opts.push({ v: mv, s: 'market' });
    const mb = catalog.prices.buy.get(id);
    if (mb != null && mb > 0) opts.push({ v: mb, s: 'merchant' });
    const recs = byResult.get(id);
    if (recs) {
      for (const r of recs) {
        let total = 0;
        let ok = true;
        for (const m of r.materials) {
          const c = cost(m.itemId, depth + 1);
          if (c == null) { ok = false; break; }
          total += c * m.amount;
        }
        if (ok) opts.push({ v: total / (r.yield || 1), s: 'craft' });
      }
    }
    if (!opts.length) { unknown.add(id); return null; }
    opts.sort((a, b) => a.v - b.v);
    unit.set(id, opts[0].v);
    src.set(id, opts[0].s);
    return opts[0].v;
  };

  // Seed every item we might need: all materials + all results.
  for (const r of catalog.recipes) {
    cost(r.resultId, 0);
    for (const m of r.materials) cost(m.itemId, 0);
  }
  return { unit, src, unknown };
}

// Rarity is encoded in the item id suffix: _1001 poor … _8001 artifact
// (same codes Item Check uses). No suffix means the base/common item.
const RARITY_BY_CODE: Record<string, string> = {
  '1001': 'poor', '2001': 'common', '3001': 'uncommon', '4001': 'rare',
  '5001': 'epic', '6001': 'legendary', '7001': 'unique', '8001': 'artifact',
};
export function rarityFromId(itemId: string): string | undefined {
  const m = /_(\d{4})$/.exec(itemId || '');
  return m ? RARITY_BY_CODE[m[1]] : undefined;
}

export type Profit = {
  recipe: Recipe;
  matCost: number;
  revenue: number;
  profit: number;
  margin: number; // profit / revenue
  missing: Mat[]; // materials with no resolvable cost
  valueSrc: string;
  // Market valuation metadata for the result (when priced via market).
  confidence?: string;
  sample?: number;
  low?: number | null;
  high?: number | null;
};

export function recipeProfit(
  r: Recipe,
  costs: CostMaps,
  prices: PriceMaps,
  marketFair?: Map<string, number>,
  info?: MarketInfo | null,
): Profit {
  let matCost = 0;
  const missing: Mat[] = [];
  for (const m of r.materials) {
    const c = costs.unit.get(m.itemId);
    if (c == null) missing.push(m);
    else matCost += c * m.amount;
  }
  // Revenue: market fair value (comparable-sales median) first, merchant
  // sell-back as fallback. Rolls decide the real sale price, so we surface
  // the estimate's confidence/sample alongside it.
  const mv = marketFair?.get(r.resultId);
  const ms = prices.sell.get(r.resultId);
  // revenue is per item; multiply by yield so a 3-ore->2-ingot smelt
  // compares craft cost against both ingots produced.
  const revenue = (mv ?? ms ?? 0) * (r.yield || 1);
  const valueSrc = mv != null ? 'market' : ms != null ? 'merchant' : 'none';
  const profit = revenue - matCost;
  return {
    recipe: r, matCost, revenue, profit,
    margin: revenue > 0 ? profit / revenue : 0, missing, valueSrc,
    confidence: valueSrc === 'market' ? info?.confidence : undefined,
    sample: valueSrc === 'market' ? info?.sample : undefined,
    low: valueSrc === 'market' ? info?.low : undefined,
    high: valueSrc === 'market' ? info?.high : undefined,
  };
}

// Cheapest recipe for an item across all merchants (by resolved material cost).
export function bestRecipeFor(
  itemId: string,
  cat: { byResult: Map<string, Recipe[]> },
  costs: CostMaps,
): Recipe | null {
  const recs = cat.byResult.get(itemId) || [];
  let best: Recipe | null = null;
  let bestCost = Infinity;
  for (const r of recs) {
    let sum = 0, ok = true;
    for (const m of r.materials) {
      const c = costs.unit.get(m.itemId);
      if (c == null) { ok = false; break; }
      sum += c * m.amount;
    }
    if (ok && sum / (r.yield || 1) < bestCost) { bestCost = sum / (r.yield || 1); best = r; }
  }
  return best;
}

// ---------- server-side price history (D1 snapshots from the cron worker) ----------

export type PricePoint = [number, number | null, number | null]; // [ts, fair, ask]

export async function fetchCraftPriceSeries(ids: string[]): Promise<Map<string, PricePoint[]>> {
  const out = new Map<string, PricePoint[]>();
  const uniq = [...new Set(ids)].slice(0, 300);
  if (!uniq.length || typeof window === 'undefined') return out;
  try {
    const r = await fetch(`/api/craft-prices?ids=${encodeURIComponent(uniq.join(','))}`);
    if (!r.ok) return out;
    const body = (await r.json())?.body || {};
    for (const [id, pts] of Object.entries(body)) out.set(id, pts as PricePoint[]);
  } catch { /* history is best-effort */ }
  return out;
}

// Reconstruct profit over time for one craftable item from price snapshots.
// For each snapshot timestamp we rebuild the market price map (latest point at
// or before that ts) and re-run the cost resolver, so craft-vs-buy decisions
// reflect what prices actually were. Returns [ts, profit] pairs, ~48 max.
export function profitSeriesFor(
  itemId: string,
  cat: { recipes: Recipe[]; prices: PriceMaps; byResult: Map<string, Recipe[]> },
  series: Map<string, PricePoint[]>,
): [number, number][] {
  const recs = cat.byResult.get(itemId) || [];
  if (!recs.length) return [];

  // Transitive closure of everything these recipes can touch.
  const needed = new Set<string>();
  const queue: string[] = [];
  for (const r of recs) { queue.push(r.resultId); for (const m of r.materials) queue.push(m.itemId); }
  while (queue.length) {
    const id = queue.shift()!;
    if (needed.has(id)) continue;
    needed.add(id);
    for (const r of cat.byResult.get(id) || []) for (const m of r.materials) queue.push(m.itemId);
  }

  // Union of timestamps, evenly sampled to <= 48 points.
  const tsSet = new Set<number>();
  for (const id of needed) for (const p of series.get(id) || []) tsSet.add(p[0]);
  const all = [...tsSet].sort((a, b) => a - b);
  if (all.length < 2) return [];
  const step = Math.max(1, Math.ceil(all.length / 48));
  const stamps = all.filter((_, i) => i % step === 0 || i === all.length - 1);

  // Latest price at-or-before each stamp, per item.
  const idx = new Map<string, number>();
  const priceAt = (id: string, t: number): number | null => {
    const pts = series.get(id);
    if (!pts?.length) return null;
    let i = idx.get(id) ?? 0;
    // points are sorted; advance while next point is still <= t
    while (i + 1 < pts.length && pts[i + 1][0] <= t) i++;
    idx.set(id, i);
    const p = pts[i];
    if (p[0] > t) return null;
    return p[1] ?? p[2];
  };

  const costMemo = new Map<string, CostMaps>();
  const out: [number, number][] = [];
  for (const t of stamps) {
    idx.clear();
    const px = new Map<string, number>();
    for (const id of needed) {
      const v = priceAt(id, t);
      if (v != null) px.set(id, v);
    }
    if (!px.has(itemId)) continue; // no revenue point yet
    const key = [...px.entries()].sort().map(([k, v]) => `${k}=${v}`).join('|');
    let costs = costMemo.get(key);
    if (!costs) { costs = craftCosts(cat, px); costMemo.set(key, costs); }
    let best: number | null = null;
    for (const r of recs) {
      const p = recipeProfit(r, costs, cat.prices, px, null);
      if (!p.missing.length && (best == null || p.profit > best)) best = p.profit;
    }
    if (best != null) out.push([t, best]);
  }
  return out;
}

// One node in the "what gets turned into what" tree. `children` only expands
// when crafting is the cheapest way to get that material; `craftCost`/`buyCost`
// always show the alternatives so the UI can compare.
export type CraftNode = {
  itemId: string;
  name: string;
  icon?: string;
  qty: number;
  unit: number | null;      // chosen cost per unit
  src: string | null;       // 'market' | 'merchant' | 'craft'
  buyCost: number | null;   // best non-craft price per unit
  craftCost: number | null; // cheapest craft cost per unit (if craftable)
  recipe?: Recipe;          // recipe achieving craftCost
  children: CraftNode[];
};

export function craftTree(
  itemId: string,
  name: string,
  icon: string | undefined,
  qty: number,
  cat: { byResult: Map<string, Recipe[]>; prices: PriceMaps },
  costs: CostMaps,
  market?: Map<string, number>,
  depth = 0,
  seen = new Set<string>(),
  forceCraft = false,
): CraftNode {
  const unit = costs.unit.get(itemId) ?? null;
  const src = costs.src.get(itemId) ?? null;
  const buyOpts = [cat.prices.buy.get(itemId), market?.get(itemId)].filter((v): v is number => v != null && v > 0);
  const buyCost = buyOpts.length ? Math.min(...buyOpts) : null;

  let craftCost: number | null = null;
  let recipe: Recipe | undefined;
  const recs = cat.byResult.get(itemId) || [];
  if (depth < 6) {
    let bestSum = Infinity;
    for (const r of recs) {
      let sum = 0, ok = true;
      for (const m of r.materials) {
        const c = costs.unit.get(m.itemId);
        if (c == null) { ok = false; break; }
        sum += c * m.amount;
      }
      if (ok && sum / (r.yield || 1) < bestSum) { bestSum = sum / (r.yield || 1); recipe = r; }
    }
    if (recipe) craftCost = bestSum;
  }

  const children: CraftNode[] = [];
  const expand = (src === 'craft' || forceCraft) && recipe && depth < 6 && !seen.has(itemId);
  if (expand) {
    const next = new Set(seen);
    next.add(itemId);
    // Show materials per unit of output: a 3-ore -> 2-ingot smelt reads
    // "1.5 ore per ingot".
    const y = recipe!.yield || 1;
    for (const m of recipe!.materials) {
      children.push(craftTree(m.itemId, m.name, m.icon, m.amount / y, cat, costs, market, depth + 1, next));
    }
  }
  return { itemId, name, icon, qty, unit, src, buyCost, craftCost, recipe, children };
}
