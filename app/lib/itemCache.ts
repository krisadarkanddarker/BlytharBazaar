// Shared item-detail cache — survives navigation between pages within the session.
const cache = new Map<string, any>();
const pending = new Map<string, Promise<any>>();
const listeners = new Set<() => void>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

// Batch cache notifications — one re-render per burst, not per item
function notify() {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    listeners.forEach(fn => fn());
  }, 50);
}

export function getCachedItem(itemId: string) {
  return cache.get(itemId);
}

export function fetchItem(itemId: string): Promise<any> {
  if (cache.has(itemId)) return Promise.resolve(cache.get(itemId));
  const inFlight = pending.get(itemId);
  if (inFlight) return inFlight;
  const p = (async () => {
    try {
      const res = await fetch(`/api/ddb/v2/items/${itemId}?locale=en`);
      if (res.ok) {
        const d = await res.json();
        const body = d.body || d;
        if (body?.name) {
          cache.set(itemId, body);
          pending.delete(itemId);
          notify();
          return body;
        }
      }
    } catch { /* ignore */ }
    pending.delete(itemId); // allow retry — a failed fetch shouldn't blacklist the item forever
    return null;
  })();
  pending.set(itemId, p);
  return p;
}

export function subscribeCache(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

// Sales history per item_id for tooltip sparklines
const salesCache = new Map<string, { price: number; at: number }[]>();
const salesPending = new Set<string>();

export function getCachedSales(itemId: string) {
  return salesCache.get(itemId);
}

export async function fetchSales(itemId: string) {
  if (salesCache.has(itemId) || salesPending.has(itemId)) return;
  salesPending.add(itemId);
  try {
    const res = await fetch(`/api/ddb/v2/price-checks?item_id=${itemId}&locale=en`);
    if (res.ok) {
      const d = await res.json();
      const sales = (d.body?.similar_sales || [])
        .filter((s: any) => s.price != null && s.sold_at)
        .map((s: any) => ({ price: s.price, at: new Date(s.sold_at).getTime() }))
        .sort((a: any, b: any) => a.at - b.at);
      salesCache.set(itemId, sales);
      notify();
    }
  } catch { /* ignore */ }
}

// ---- Item catalog (all archetypes) — loaded once, shared by Market / Item Check / Kit Builder ----
export interface CatalogItem {
  value: string; label: string; rarities: string[];
  slot: string; hand: string; reqClass?: string[];
}
const CATALOG_KEY = 'bb-catalog-v1';
const CATALOG_TTL = 12 * 60 * 60 * 1000; // 12h — the catalog only changes with game patches
let catalogPromise: Promise<CatalogItem[]> | null = null;

export function loadCatalog(): Promise<CatalogItem[]> {
  if (catalogPromise) return catalogPromise;
  catalogPromise = (async () => {
    try {
      const raw = localStorage.getItem(CATALOG_KEY);
      if (raw) {
        const c = JSON.parse(raw);
        if (c && Array.isArray(c.items) && c.items.length && Date.now() - c.at < CATALOG_TTL) return c.items as CatalogItem[];
      }
    } catch { /* storage unavailable or corrupt — fall through to network */ }
    const all: CatalogItem[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    let complete = false;
    for (let p = 0; p < 40; p++) {
      try {
        const res: Response = await fetch(`/api/ddb/v2/items?archetypes=1&limit=50&locale=en${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        if (!res.ok) break;
        const data: any = await res.json();
        for (const it of data.body || []) {
          const val = it.archetype || it.id || '';
          if (!seen.has(val)) {
            seen.add(val);
            all.push({ value: val, label: it.name || val, rarities: it.rarities || [], slot: it.slot_type || '', hand: it.hand_type || '', reqClass: it.required_class });
          }
        }
        const next: string | null = data.pagination?.next || null;
        if (!next || next === cursor) { complete = true; break; }
        cursor = next;
      } catch { break; }
    }
    if (complete) {
      try { localStorage.setItem(CATALOG_KEY, JSON.stringify({ at: Date.now(), items: all })); } catch { /* quota/private mode */ }
    } else {
      catalogPromise = null; // partial load: let the next caller retry
    }
    return all;
  })();
  return catalogPromise;
}
