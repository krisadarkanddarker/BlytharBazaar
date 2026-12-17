import { getMe } from './account';

export const WATCH_KEY = 'krisa_watchlist';

export interface WatchEntry {
  itemId: string;
  archetype: string;
  rarity: string;
  target: number | null;
  attrs?: Record<string, number>;
}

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
