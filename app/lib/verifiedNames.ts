// Names of characters verified for the current season, from the rooms
// worker. Used to badge verified players in the trade-chat feed.
let cache: { names: Set<string>; at: number } | null = null;

export async function getVerifiedNames(): Promise<Set<string>> {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.names;
  try {
    const r = await fetch('/rooms/api/verified-names');
    const d = r.ok ? await r.json() : { names: [] };
    cache = { names: new Set((d.names || []).map((n: string) => n.toLowerCase())), at: Date.now() };
    return cache.names;
  } catch {
    return cache?.names || new Set();
  }
}
