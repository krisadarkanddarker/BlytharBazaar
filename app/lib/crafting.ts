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

// Watched craft recipe keys + profit history, persisted locally.
export const WATCH_KEY = 'bb_watched_crafts';
export function loadWatchedCrafts(): string[] {
  try { if (typeof localStorage === 'undefined') return []; const v = JSON.parse(localStorage.getItem(WATCH_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function saveWatchedCrafts(keys: string[]) {
  try { localStorage.setItem(WATCH_KEY, JSON.stringify(keys)); window.dispatchEvent(new Event('craft-watch-changed')); } catch { /* ignore */ }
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

// Market fair value via price-checks (cached upstream). Returns gold per unit.
const marketCache = new Map<string, Promise<number | null>>();
export function marketValue(itemId: string): Promise<number | null> {
  let p = marketCache.get(itemId);
  if (!p) {
    p = ddb(`v2/price-checks?item_id=${encodeURIComponent(itemId)}&locale=en`)
      .then(j => {
        const v = bodyOf(j)?.valuation;
        const val = v?.fair_value ?? v?.lowest_ask ?? null;
        return typeof val === 'number' && val > 0 ? val : null;
      })
      .catch(() => null);
    marketCache.set(itemId, p);
  }
  return p;
}

export type CostMaps = {
  // resolved acquisition cost per item (gold/unit): min(market ask-ish, merchant buy, craft cost)
  unit: Map<string, number>;
  // where the cost came from, for display
  src: Map<string, string>;
  unknown: Set<string>;
};

// Cheapest way to obtain one unit of `itemId`, recursively allowing crafted
// intermediates. `market` optionally supplies live valuations; merchant prices
// and recipes come from the catalog. Depth-limited against cycles.
export function craftCosts(
  catalog: { recipes: Recipe[]; prices: PriceMaps; byResult: Map<string, Recipe[]> },
  market?: Map<string, number>,
): CostMaps {
  const unit = new Map<string, number>();
  const src = new Map<string, string>();
  const unknown = new Set<string>();
  const byResult = catalog.byResult;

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
      for (const r of recs.slice(0, 3)) {
        let total = 0;
        let ok = true;
        for (const m of r.materials) {
          const c = cost(m.itemId, depth + 1);
          if (c == null) { ok = false; break; }
          total += c * m.amount;
        }
        if (ok) opts.push({ v: total, s: 'craft' });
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

export type Profit = {
  recipe: Recipe;
  matCost: number;
  revenue: number;
  profit: number;
  margin: number; // profit / revenue
  missing: Mat[]; // materials with no resolvable cost
  valueSrc: string;
};

export function recipeProfit(
  r: Recipe,
  costs: CostMaps,
  prices: PriceMaps,
  market?: Map<string, number>,
): Profit {
  let matCost = 0;
  const missing: Mat[] = [];
  for (const m of r.materials) {
    const c = costs.unit.get(m.itemId);
    if (c == null) missing.push(m);
    else matCost += c * m.amount;
  }
  // Revenue: merchant sell-back first (guaranteed), else market fair value.
  const ms = prices.sell.get(r.resultId);
  const mv = market?.get(r.resultId);
  const revenue = ms ?? mv ?? 0;
  const valueSrc = ms != null ? 'merchant' : mv != null ? 'market' : 'none';
  const profit = revenue - matCost;
  return { recipe: r, matCost, revenue, profit, margin: revenue > 0 ? profit / revenue : 0, missing, valueSrc };
}
