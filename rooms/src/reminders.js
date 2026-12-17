// Cron job: email hosts when their room is about to expire off the board.
// Runs every 5 minutes; each room gets at most one ~30-minute and one
// ~10-minute reminder (flags on the rooms row, reset if the host bumps).
import { sendMail } from './util.js';

export async function sendRoomReminders(env) {
  const now = Date.now();
  // ~30 minutes left: expires within the next 35 min but more than 12 min away.
  const soon = await env.DB.prepare(`SELECT r.id, r.name, r.mode, r.team, r.map, r.code, r.expires_at, u.email
    FROM rooms r JOIN users u ON u.id = r.host_user_id
    WHERE r.closed = 0 AND r.reminded_30 = 0 AND r.expires_at > ? AND r.expires_at <= ? AND u.email IS NOT NULL`)
    .bind(now + 12 * 60 * 1000, now + 35 * 60 * 1000).all();
  for (const r of soon.results || []) {
    try {
      await sendMail(env, r.email, 'Your Blythar Bazaar room is ending soon',
        `Your room "${r.name || `${r.team} · ${r.map}`}" (${r.mode} · ${r.team} · ${r.map}) comes off the board in about 30 minutes.\n\n` +
        `Open the board and use "My host page" to keep it up, or "Still open" on the host page to bump it.\n\n${env.SITE_URL}${env.BASE_PATH}/`);
      await env.DB.prepare('UPDATE rooms SET reminded_30 = 1 WHERE id = ?').bind(r.id).run();
    } catch (e) { console.error('reminder 30m failed', r.id, e); }
  }
  // ~10 minutes left.
  const last = await env.DB.prepare(`SELECT r.id, r.name, r.mode, r.team, r.map, r.expires_at, u.email
    FROM rooms r JOIN users u ON u.id = r.host_user_id
    WHERE r.closed = 0 AND r.reminded_10 = 0 AND r.expires_at > ? AND r.expires_at <= ? AND u.email IS NOT NULL`)
    .bind(now, now + 12 * 60 * 1000).all();
  for (const r of last.results || []) {
    try {
      await sendMail(env, r.email, 'Your Blythar Bazaar room ends in about 10 minutes',
        `Your room "${r.name || `${r.team} · ${r.map}`}" (${r.mode} · ${r.team} · ${r.map}) comes off the board in about 10 minutes.\n\n` +
        `Open the board and use "My host page" to keep it up, or "Still open" on the host page to bump it.\n\n${env.SITE_URL}${env.BASE_PATH}/`);
      await env.DB.prepare('UPDATE rooms SET reminded_10 = 1 WHERE id = ?').bind(r.id).run();
    } catch (e) { console.error('reminder 10m failed', r.id, e); }
  }
}
