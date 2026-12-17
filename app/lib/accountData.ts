// Generic per-account JSON storage on the rooms worker
// (GET/PUT /rooms/api/me/data/<key>). Returns null when signed out.
import { getMe } from './account';

export async function getAccountData<T = any>(key: string): Promise<T | null> {
  const me = await getMe();
  if (!me) return null;
  try {
    const r = await fetch(`/rooms/api/me/data/${key}`, { credentials: 'include' });
    if (!r.ok) return null;
    const d = await r.json();
    return (d.value ?? null) as T | null;
  } catch { return null; }
}

export async function putAccountData(key: string, value: any): Promise<boolean> {
  const me = await getMe();
  if (!me) return false;
  try {
    const r = await fetch(`/rooms/api/me/data/${key}`, {
      method: 'PUT', credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ value })
    });
    return r.ok;
  } catch { return false; }
}
