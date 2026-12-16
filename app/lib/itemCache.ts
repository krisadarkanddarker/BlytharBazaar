// Shared item-detail cache — survives navigation between pages within the session.
const cache = new Map<string, any>();
const pending = new Set<string>();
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

export async function fetchItem(itemId: string): Promise<any> {
  if (cache.has(itemId)) return cache.get(itemId);
  if (pending.has(itemId)) return null;
  pending.add(itemId);
  try {
    const res = await fetch(`/api/ddb/v2/items/${itemId}?locale=en`);
    if (res.ok) {
      const d = await res.json();
      const body = d.body || d;
      if (body?.name) {
        cache.set(itemId, body);
        notify();
        return body;
      }
    }
  } catch { /* ignore */ }
  pending.delete(itemId); // allow retry — a failed fetch shouldn't blacklist the item forever
  return null;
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
