// Names of characters verified for the current season, from the rooms
// worker. Used to badge verified players in the trade-chat feed and link
// their names to profiles.
let cache: { names: Set<string>; users: Map<string, string>; at: number } | null = null;

export async function getVerifiedNames(): Promise<{ names: Set<string>; users: Map<string, string> }> {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return { names: cache.names, users: cache.users };
  try {
    const r = await fetch('/rooms/api/verified-names');
    const d = r.ok ? await r.json() : { names: [], users: {} };
    const names = new Set<string>((d.names || []).map((n: string) => n.toLowerCase()));
    const users = new Map<string, string>();
    for (const [k, v] of Object.entries(d.users || {})) users.set(k.toLowerCase(), String(v));
    cache = { names, users, at: Date.now() };
    return { names, users };
  } catch {
    return { names: cache?.names ?? new Set<string>(), users: cache?.users ?? new Map<string, string>() };
  }
}
