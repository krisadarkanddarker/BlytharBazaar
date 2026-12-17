// Cron job: email hosts when their room is about to expire off the board,
// and email users when a watchlist item drops to its target price.
// Runs every 5 minutes; each room gets at most one ~30-minute and one
// ~10-minute reminder (flags on the rooms row, reset if the host bumps).
import { sendMail, emailPref, notify } from './util.js';

const ALERT_EVERY_MS = 15 * 60 * 1000; // price alerts check at most this often
const ALERT_MAX_FETCHES = 80; // market lookups per run, to stay polite to the API

export async function sendRoomReminders(env) {
  const now = Date.now();
  // Read notifications are mail: purge anything opened more than 48h ago.
  await env.DB.prepare('DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < ?')
    .bind(now - 48 * 60 * 60 * 1000).run().catch(() => {});
  // ~30 minutes left: expires within the next 35 min but more than 12 min away.
  const soon = await env.DB.prepare(`SELECT r.id, r.name, r.mode, r.team, r.map, r.code, r.expires_at, u.email, u.email_prefs
    FROM rooms r JOIN users u ON u.id = r.host_user_id
    WHERE r.closed = 0 AND r.reminded_30 = 0 AND r.expires_at > ? AND r.expires_at <= ? AND u.email IS NOT NULL`)
    .bind(now + 12 * 60 * 1000, now + 35 * 60 * 1000).all();
  for (const r of soon.results || []) {
    if (!emailPref(r.email_prefs, 'rooms')) continue;
    try {
      await sendMail(env, r.email, 'Your Blythar Bazaar room is ending soon',
        `Your room "${r.name || `${r.team} · ${r.map}`}" (${r.mode} · ${r.team} · ${r.map}) comes off the board in about 30 minutes.\n\n` +
        `Open the board and use "My host page" to keep it up, or "Still open" on the host page to bump it.\n\n${env.SITE_URL}${env.BASE_PATH}/`);
      await env.DB.prepare('UPDATE rooms SET reminded_30 = 1 WHERE id = ?').bind(r.id).run();
    } catch (e) { console.error('reminder 30m failed', r.id, e); }
  }
  // ~10 minutes left.
  const last = await env.DB.prepare(`SELECT r.id, r.name, r.mode, r.team, r.map, r.expires_at, u.email, u.email_prefs
    FROM rooms r JOIN users u ON u.id = r.host_user_id
    WHERE r.closed = 0 AND r.reminded_10 = 0 AND r.expires_at > ? AND r.expires_at <= ? AND u.email IS NOT NULL`)
    .bind(now, now + 12 * 60 * 1000).all();
  for (const r of last.results || []) {
    if (!emailPref(r.email_prefs, 'rooms')) continue;
    try {
      await sendMail(env, r.email, 'Your Blythar Bazaar room ends in about 10 minutes',
        `Your room "${r.name || `${r.team} · ${r.map}`}" (${r.mode} · ${r.team} · ${r.map}) comes off the board in about 10 minutes.\n\n` +
        `Open the board and use "My host page" to keep it up, or "Still open" on the host page to bump it.\n\n${env.SITE_URL}${env.BASE_PATH}/`);
      await env.DB.prepare('UPDATE rooms SET reminded_10 = 1 WHERE id = ?').bind(r.id).run();
    } catch (e) { console.error('reminder 10m failed', r.id, e); }
  }
  await checkPriceAlerts(env);
  await notifyPlayersRoomEnding(env, now);
}

// Players in a room get a one-time heads-up ~15 minutes before it leaves the
// board, so they know to wrap up or hop off.
async function notifyPlayersRoomEnding(env, now) {
  const { results: rooms } = await env.DB.prepare(`SELECT id, name, team, map, host_user_id FROM rooms
    WHERE closed = 0 AND expires_at > ? AND expires_at <= ?`).bind(now, now + 20 * 60 * 1000).all();
  for (const r of rooms || []) {
    const mark = `exprem:${r.id}`;
    if (await env.SHOTS.get(mark)) continue;
    await env.SHOTS.put(mark, '1', { expirationTtl: 4 * 60 * 60 });
    const label = r.name || `${r.team} · ${r.map}`;
    const { results: seats } = await env.DB.prepare(`SELECT DISTINCT user_id FROM seats WHERE room_id = ? AND user_id IS NOT NULL AND status IN ('in','confirmed')`).bind(r.id).all();
    const ids = new Set(seats.map((s) => s.user_id));
    if (r.host_user_id) ids.add(r.host_user_id);
    for (const uid of ids) await notify(env, uid, 'room', `"${label}" comes off the board in about 15 minutes.`, `${env.BASE_PATH}/`);
  }
}

// Watchlist price alerts: read every account's saved watchlist from KV, ask
// the market API for the cheapest matching ask, and email once per new low.
async function checkPriceAlerts(env) {
  const last = Number(await env.SHOTS.get('alerts:last') || 0);
  if (Date.now() - last < ALERT_EVERY_MS) return;
  await env.SHOTS.put('alerts:last', String(Date.now()));
  let keys;
  try { keys = await env.SHOTS.list({ prefix: 'data:' }); } catch (e) { console.error('alerts list failed', e); return; }
  const watchKeys = (keys.keys || []).map((k) => k.name).filter((n) => n.endsWith(':watchlist'));
  let fetches = 0;
  for (const k of watchKeys) {
    if (fetches >= ALERT_MAX_FETCHES) break;
    const uid = k.slice('data:'.length, k.length - ':watchlist'.length);
    let list;
    try { list = JSON.parse((await env.SHOTS.get(k)) || '[]'); } catch { continue; }
    if (!Array.isArray(list)) continue;
    const targets = list.filter((w) => w && w.target != null && w.itemId);
    if (!targets.length) continue;
    const user = await env.DB.prepare('SELECT email, display_name, email_prefs FROM users WHERE id = ?').bind(uid).first();
    if (!user) continue;
    let state = {};
    try { state = JSON.parse((await env.SHOTS.get(`alerts:${uid}`)) || '{}') || {}; } catch { state = {}; }
    const hits = [];
    for (const w of targets) {
      if (fetches >= ALERT_MAX_FETCHES) break;
      fetches++;
      const key = `${w.itemId}|${JSON.stringify(w.attrs || {})}`;
      try {
        const params = new URLSearchParams({ item_id: w.itemId, limit: '1', sort: 'price:asc', locale: 'en', has_expired: 'false', listing_state: 'active' });
        for (const [slug, val] of Object.entries(w.attrs || {})) params.set(`secondary[${slug}]`, `${val}:9999`);
        const r = await fetch(`${env.SITE_URL}/api/ddb/v2/market?${params}`);
        const d = r.ok ? await r.json() : { body: [] };
        const price = d.body?.[0]?.price;
        if (price == null) continue;
        const lastHit = state[key];
        if (price <= w.target && (lastHit == null || price < lastHit)) {
          hits.push({ name: String(w.archetype || w.itemId).replace(/^id\.item\./, '').replace(/_\d+$/, '').replace(/_/g, ' '), price, target: w.target });
        }
        state[key] = price <= w.target ? price : null;
      } catch { /* skip this entry */ }
    }
    try { await env.SHOTS.put(`alerts:${uid}`, JSON.stringify(state)); } catch { /* ignore */ }
    if (!hits.length) continue;
    const lines = hits.map((h) => `- ${h.name}: ${h.price.toLocaleString()}g (target ${h.target.toLocaleString()}g)`).join('\n');
    const summary = `${hits.length} watchlist target${hits.length === 1 ? '' : 's'} hit — best: ${hits[0].name} at ${hits[0].price.toLocaleString()}g.`;
    try { await notify(env, uid, 'watch', summary, `${env.SITE_URL}/`); } catch (e) { console.error('watchlist notify failed', uid, e); }
    if (user.email && emailPref(user.email_prefs, 'alerts')) {
      try {
        await sendMail(env, user.email, `${hits.length} watchlist target${hits.length === 1 ? '' : 's'} hit`,
          `Hi${user.display_name ? ` ${user.display_name}` : ''}, these watched items just dropped to your target price:\n\n${lines}\n\nSee your watchlist at ${env.SITE_URL}/\n\nYou're getting this because you set a target price on the Blythar Bazaar watchlist.`);
      } catch (e) { console.error('price alert email failed', uid, e); }
    }
  }
}
