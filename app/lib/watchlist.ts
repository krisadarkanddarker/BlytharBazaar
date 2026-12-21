import { getMe } from './account';

export const WATCH_KEY = 'krisa_watchlist';

export interface WatchEntry {
  itemId: string;
  archetype: string;
  rarity: string;
  target: number | null;
  attrs?: Record<string, number>;
  // 'under' (default): alert when the cheapest matching listing is at or below
  // target. 'over': alert when it is at or above target.
  dir?: 'under' | 'over';
}

export const atTarget = (w: Pick<WatchEntry, 'target' | 'dir'>, price: number | null | undefined) =>
  w.target != null && price != null && (w.dir === 'over' ? price >= w.target : price <= w.target);

export const loadWatch = (): WatchEntry[] => {
  try { return JSON.parse(localStorage.getItem(WATCH_KEY) || '[]'); } catch { return []; }
};

const DATA_API = '/rooms/api/me/data/watchlist';
let synced = false;

function pushWatchlist(list: WatchEntry[]) {
  fetch(DATA_API, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: list }),
  }).catch(() => { /* offline or signed out */ });
}

// Call once per page load. Signed-in users get their account copy (server
// wins when it has entries); guests and first-timers keep localStorage,
// which is pushed up to the account when one exists.
export async function syncWatchlist() {
  if (synced) return;
  synced = true;
  const me = await getMe();
  if (!me) return;
  try {
    const r = await fetch(DATA_API, { credentials: 'include' });
    if (!r.ok) return;
    const d = await r.json();
    const remote: WatchEntry[] | null = Array.isArray(d.value) ? d.value : null;
    const local = loadWatch();
    if (remote && remote.length) {
      if (JSON.stringify(remote) !== JSON.stringify(local)) {
        localStorage.setItem(WATCH_KEY, JSON.stringify(remote));
        window.dispatchEvent(new Event('watchlist-changed'));
      }
    } else if (local.length) {
      pushWatchlist(local);
    }
  } catch { /* offline */ }
}

export function saveWatch(list: WatchEntry[]) {
  try { localStorage.setItem(WATCH_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('watchlist-changed'));
  getMe().then(me => { if (me) pushWatchlist(list); });
}

// ---- Alert state shared by the header, the watchlist panel and the rooms pages ----

export const SOUND_KEY = 'krisa_watch_sound'; // '0' = sound off, anything else = on
const ACK_KEY = 'krisa_watch_acked'; // watchKey -> price the player already clicked on
export const HITS_KEY = 'krisa_watch_hits'; // latest hits, read by the rooms pages' Home link

export const watchKey = (w: Pick<WatchEntry, 'itemId' | 'attrs'>) => `${w.itemId}|${JSON.stringify(w.attrs || {})}`;

export function soundEnabled(): boolean {
  try { return localStorage.getItem(SOUND_KEY) !== '0'; } catch { return true; }
}

export function setSoundEnabled(on: boolean) {
  try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch { /* ignore */ }
  window.dispatchEvent(new Event('watch-alerts-changed'));
}

function loadAcked(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(ACK_KEY) || '{}') || {}; } catch { return {}; }
}

// A hit counts as seen once its row is clicked at that price; a price further
// past the target (lower for under, higher for over) rings again.
export function isAcked(key: string, price: number, over = false): boolean {
  const p = loadAcked()[key];
  return p != null && (over ? price <= p : price >= p);
}

export function ackWatch(key: string, price: number | undefined, over = false) {
  if (price == null) return;
  const a = loadAcked();
  if (a[key] != null && (over ? a[key] >= price : a[key] <= price)) return;
  a[key] = price;
  try { localStorage.setItem(ACK_KEY, JSON.stringify(a)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('watch-alerts-changed'));
}

// Drop acknowledgements for entries whose price went back above target, so a
// later drop rings again.
export function pruneAcked(hitKeys: string[]) {
  const a = loadAcked();
  const keep: Record<string, number> = {};
  for (const k of hitKeys) if (a[k] != null) keep[k] = a[k];
  try { localStorage.setItem(ACK_KEY, JSON.stringify(keep)); } catch { /* ignore */ }
}
