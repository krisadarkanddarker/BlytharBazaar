// Shared account on the Rooms worker (blytharbazaar.com/rooms). One sign-in
// covers the whole domain; /rooms/api/me reports who the visitor is.
// The result is cached in sessionStorage so the header doesn't flicker when
// pages remount or the tab regains focus.

export interface MeUser {
  id: string;
  displayName: string | null;
  region: string | null;
  discordName: string | null;
  about: string | null;
  isAdmin: boolean;
  verifiedCharacters: number;
  memberSince: number;
  avatarUrl?: string | null;
}

const ME_API = '/rooms/api/me';
const CACHE_KEY = 'rb_me_cache';
const FRESH_MS = 60 * 1000;

let mem: { user: MeUser | null; at: number } | null = null;

function readCache(): { user: MeUser | null; at: number } | null {
  if (mem) return mem;
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (raw) mem = JSON.parse(raw);
  } catch { /* ignore */ }
  return mem;
}

// Synchronous read for first render — returns the last known user (or null
// when we've never checked), so the header doesn't flash on navigation.
export function peekMe(): MeUser | null | undefined {
  const c = readCache();
  return c ? c.user : undefined;
}

export async function getMe(force = false): Promise<MeUser | null> {
  const c = readCache();
  if (!force && c && Date.now() - c.at < FRESH_MS) return c.user;
  try {
    const r = await fetch(ME_API, { credentials: 'include' });
    const d = r.ok ? await r.json() : { user: null };
    const user: MeUser | null = d.user || null;
    mem = { user, at: Date.now() };
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(mem)); } catch { /* ignore */ }
    return user;
  } catch {
    // Network hiccup: keep showing the last known state rather than flashing "Sign in".
    return c ? c.user : null;
  }
}

export function clearMeCache() {
  mem = null;
  try { sessionStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
}
