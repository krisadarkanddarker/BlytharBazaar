import { NextRequest, NextResponse } from 'next/server';
import { getCloudflareContext } from '@opennextjs/cloudflare';

export const dynamic = 'force-dynamic';

// Craft price history from the cron worker's D1 snapshots.
// GET /api/craft-prices?ids=id.item.a,id.item.b → { body: { id: [[ts, fair, ask], ...] } }
export async function GET(req: NextRequest) {
  try {
    const { env } = getCloudflareContext();
    const ids = (req.nextUrl.searchParams.get('ids') || '')
      .split(',').map(s => s.trim()).filter(Boolean).slice(0, 300);
    if (!ids.length) return NextResponse.json({ body: {} });
    const db = (env as any).DB;
    const since = Date.now() - 30 * 86400e3;
    const ph = ids.map(() => '?').join(',');
    const { results } = await db.prepare(
      `SELECT item_id, ts, fair, ask FROM craft_snapshots WHERE item_id IN (${ph}) AND ts >= ? ORDER BY ts ASC`
    ).bind(...ids, since).all();
    const out: Record<string, [number, number | null, number | null][]> = {};
    for (const r of (results || []) as any[]) {
      (out[r.item_id] ||= []).push([r.ts, r.fair ?? null, r.ask ?? null]);
    }
    return NextResponse.json({ body: out }, { headers: { 'cache-control': 'public, max-age=300' } });
  } catch {
    return NextResponse.json({ body: {} });
  }
}
