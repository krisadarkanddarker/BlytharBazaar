// Blythar Bazaar room board: a Worker serving everything under BASE_PATH (/rooms).
import { json, fail, randomId, parseCookies, cookie, UserError, sameOrigin, pruneHits } from './util.js';
import { listRooms, createRoom, myRoomLink, mySeat, takeSeat, seatAction, reportRoom, hostView, hostAction, seatChat, hostChat } from './rooms.js';
import { boardPage, postPage, hostPage, notFoundPage } from './pages.js';
import { authRoutes, currentUser } from './auth.js';
import { characterRoutes } from './characters.js';
import { profilePage, charactersPage } from './account-pages.js';
import { socialRoutes } from './social.js';
import { communityRoutes } from './community.js';
import { pinRoutes } from './pins.js';
import { friendsPage, notificationsPage } from './community-pages.js';
import { sendRoomReminders } from './reminders.js';
import { snapshotCraftPrices } from './craft-snapshots.js';
import { checkCraftAlerts } from './craft-alerts.js';
import { discordRoutes } from './discord.js';

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY'
};

export default {
  // Cron: room-expiry email reminders + craft price snapshots.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendRoomReminders(env).catch((e) => console.error('reminders failed', e)));
    ctx.waitUntil(snapshotCraftPrices(env));
    ctx.waitUntil(checkCraftAlerts(env).catch((e) => console.error('craft alerts failed', e)));
    // Once an hour, drop rate-limit rows older than any limit looks back (1 day).
    if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() < 5) {
      ctx.waitUntil(pruneHits(env).catch((e) => console.error('hits prune failed', e)));
    }
  },
  async fetch(req, env) {
    const url = new URL(req.url);
    const base = env.BASE_PATH || '/rooms';
    if (url.pathname !== base && !url.pathname.startsWith(base + '/')) return new Response('Not found', { status: 404 });
    const path = url.pathname.slice(base.length) || '/';

    const cookies = parseCookies(req);
    let guest = cookies.rb_guest;
    const setCookies = [];
    if (!guest || !/^[A-Za-z0-9_-]{20,40}$/.test(guest)) {
      guest = randomId(18);
      setCookies.push(cookie('rb_guest', guest, { maxAge: 60 * 60 * 24 * 365, path: base }));
    }
    const ctx = { guest, user: await currentUser(req, env, cookies), base, setCookies };

    let res;
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req, env)) throw new UserError('Cross-site request blocked.', 403);
      res = await route(req, env, ctx, url, path);
    } catch (e) {
      if (e instanceof UserError) res = fail(e.message, e.status, e.extra);
      else { console.error(e); res = fail('Something went wrong on our side.', 500); }
    }
    const out = new Response(res.body, res);
    for (const c of ctx.setCookies) out.headers.append('set-cookie', c);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
    // "Ligaie" gets a gradient name wherever it appears as element text.
    // Only matches right after a tag close and skips <script> blocks, so
    // attributes and JS strings are untouched.
    if ((out.headers.get('content-type') || '').includes('text/html')) {
      const html = await out.text();
      const marked = html
        .split(/(<script[\s\S]*?<\/script>)/gi)
        .map((part, i) => i % 2 ? part : part.replace(/(>)(\s*)(Ligaie)\b/gi, '$1$2<span class="ligae">$3</span>'))
        .join('');
      out.headers.delete('content-length'); // body changed size
      return new Response(marked, { status: out.status, statusText: out.statusText, headers: out.headers });
    }
    return out;
  }
};

async function route(req, env, ctx, url, path) {
  const m = req.method;
  let p;
  if (path === '/' && m === 'GET') return boardPage(env, ctx);
  if (path === '/post' && m === 'GET') return postPage(env, ctx);
  if ((p = path.match(/^\/u\/([A-Za-z0-9_-]{1,40})$/)) && m === 'GET') return profilePage(env, ctx, p[1]);
  if (path === '/characters' && m === 'GET') return charactersPage(env, ctx);
  if (path === '/friends' && m === 'GET') return friendsPage(env, ctx);
  if (path === '/notifications' && m === 'GET') return notificationsPage(env, ctx);
  if ((p = path.match(/^\/manage\/([A-Za-z0-9_-]+)$/)) && m === 'GET') return hostPage(env, ctx, p[1]);

  if (path === '/api/rooms' && m === 'GET') return listRooms(env, url);
  if (path === '/api/rooms' && m === 'POST') return createRoom(req, env, ctx);
  if (path === '/api/me/seat' && m === 'GET') return mySeat(env, ctx);
  if ((p = path.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)\/seat$/)) && m === 'POST') return takeSeat(req, env, ctx, p[1]);
  if ((p = path.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)\/report$/)) && m === 'POST') return reportRoom(req, env, ctx, p[1]);
  if (path === '/api/me/room' && m === 'POST') return myRoomLink(env, ctx);
  if ((p = path.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)\/chat$/)) && (m === 'GET' || m === 'POST')) return seatChat(req, env, ctx, p[1], url);
  if ((p = path.match(/^\/api\/seats\/([A-Za-z0-9_-]+)\/(leave)$/)) && m === 'POST') return seatAction(env, ctx, p[1], p[2]);
  if ((p = path.match(/^\/api\/manage\/([A-Za-z0-9_-]+)$/)) && m === 'GET') return hostView(env, p[1]);
  if ((p = path.match(/^\/api\/manage\/([A-Za-z0-9_-]+)\/(bump|close|start)$/)) && m === 'POST') return hostAction(env, p[1], p[2]);
  if ((p = path.match(/^\/api\/manage\/([A-Za-z0-9_-]+)\/chat$/)) && (m === 'GET' || m === 'POST')) return hostChat(req, env, p[1], url);
  if ((p = path.match(/^\/api\/manage\/([A-Za-z0-9_-]+)\/(confirm|kick)\/([A-Za-z0-9_-]+)$/)) && m === 'POST') return hostAction(env, p[1], p[2], p[3]);

  const a = await authRoutes(req, env, ctx, url, path);
  if (a) return a;
  const c = await characterRoutes(req, env, ctx, url, path);
  if (c) return c;
  const s = await socialRoutes(req, env, ctx, url, path);
  if (s) return s;
  const cm = await communityRoutes(req, env, ctx, url, path);
  if (cm) return cm;
  const pn = await pinRoutes(req, env, ctx, url, path);
  if (pn) return pn;
  const dc = await discordRoutes(req, env, ctx, url, path);
  if (dc) return dc;

  if (path.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
  return notFoundPage(env, ctx);
}
