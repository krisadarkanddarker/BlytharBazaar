// Craft profit alerts. Every ~30 min this recomputes the best profit per
// craft for every account watching crafts (data:*:craftwatch in KV), using
// the latest D1 price snapshots plus merchant buy/sell prices — the same
// math the site's crafting page runs. Notifies on profit flips and on
// material prices spiking >=20% since the last check.
import { notify, sendMail, emailPref } from './util.js';
import { getCraftCatalog } from './craft-snapshots.js';

const EVERY = 30 * 60 * 1000;
const GOLD = 'id.item.gold_coins';
const SILVER = 'id.item.silver_coin';
const SPIKE = 1.2;
const SPIKE_COOLDOWN = 24 * 3600 * 1000;
const MAX_ITEMS = 20;
const MAX_USERS = 200;

const prettyName = (id) =>
  String(id || '').replace(/^id\.item\./, '').replace(/_\d{4}$/, '').replace(/_/g, ' ');

function byResultMap(recipes) {
  const m = new Map();
  for (const r of recipes || []) {
    const l = m.get(r.resultId) || [];
    l.push(r);
    m.set(r.resultId, l);
  }
  return m;
}

// Port of the site's craftCosts(): cheapest unit cost per item = min(market
// fair, merchant buy, craft cost) with craftable intermediates resolved
// recursively. `market` maps itemId -> gold (snapshot fair ?? ask).
function craftCosts(cat, market) {
  const unit = new Map();
  const unknown = new Set();
  unit.set(GOLD, 1);
  // Treasurer exchanges 15 silver -> 5 gold, so a silver coin's floor is 1/3g.
  unit.set(SILVER, 1 / 3);
  const cost = (id, depth) => {
    if (unit.has(id)) return unit.get(id);
    if (depth > 6 || unknown.has(id)) return null;
    const opts = [];
    const mv = market.get(id);
    if (mv != null && mv > 0) opts.push(mv);
    const mb = cat.buy[id];
    if (mb != null && mb > 0) opts.push(mb);
    for (const r of cat.byResult.get(id) || []) {
      let total = 0, ok = true;
      for (const m of r.materials) {
        const c = cost(m.itemId, depth + 1);
        if (c == null) { ok = false; break; }
        total += c * m.amount;
      }
      if (ok) opts.push(total / (r.yield || 1));
    }
    if (!opts.length) { unknown.add(id); return null; }
    const v = Math.min(...opts);
    unit.set(id, v);
    return v;
  };
  for (const r of cat.recipes) {
    cost(r.resultId, 0);
    for (const m of r.materials) cost(m.itemId, 0);
  }
  return { unit, unknown };
}

// Best profit across all merchant recipes for one item.
function bestProfit(itemId, cat, costs, market) {
  let best = null;
  for (const r of cat.byResult.get(itemId) || []) {
    let mc = 0, ok = true;
    for (const m of r.materials) {
      const c = costs.unit.get(m.itemId);
      if (c == null) { ok = false; break; }
      mc += c * m.amount;
    }
    if (!ok) continue;
    const rev = (market.get(r.resultId) ?? cat.sell[r.resultId] ?? 0) * (r.yield || 1);
    const p = rev - mc;
    if (best == null || p > best) best = p;
  }
  return best;
}

export async function checkCraftAlerts(env) {
  const last = Number(await env.SHOTS.get('craftalerts:last') || 0);
  if (Date.now() - last < EVERY) return;
  await env.SHOTS.put('craftalerts:last', String(Date.now()));

  const catJson = await getCraftCatalog(env);
  if (!catJson?.recipes?.length) return;
  const cat = {
    recipes: catJson.recipes,
    buy: catJson.buy || {},
    sell: catJson.sell || {},
    byResult: byResultMap(catJson.recipes),
  };

  // Collect craft watchers from account data blobs. KV list paginates at
  // 1000 keys — keep going until we've seen them all (capped for safety).
  const kvKeys = [];
  try {
    let cursor;
    do {
      const page = await env.SHOTS.list({ prefix: 'data:', cursor, limit: 1000 });
      kvKeys.push(...(page.keys || []));
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor && kvKeys.length < 20000);
  } catch { return; }
  const watchers = [];
  for (const k of kvKeys) {
    if (watchers.length >= MAX_USERS) break;
    if (!k.name.endsWith(':craftwatch')) continue;
    const uid = k.name.slice('data:'.length, k.name.length - ':craftwatch'.length);
    try {
      const v = JSON.parse((await env.SHOTS.get(k.name)) || '[]');
      const items = (Array.isArray(v) ? v : []).filter(x => typeof x === 'string').slice(0, MAX_ITEMS);
      if (items.length) watchers.push({ uid, items });
    } catch { /* skip */ }
  }
  if (!watchers.length) return;

  // Transitive closure of every watched item's recipe tree -> price lookups.
  const perUser = watchers.map(w => {
    const needed = new Set();
    const queue = [];
    for (const id of w.items) {
      for (const r of cat.byResult.get(id) || []) {
        queue.push(r.resultId);
        for (const m of r.materials) queue.push(m.itemId);
      }
    }
    while (queue.length) {
      const id = queue.shift();
      if (needed.has(id)) continue;
      needed.add(id);
      for (const r of cat.byResult.get(id) || []) for (const m of r.materials) queue.push(m.itemId);
    }
    return { ...w, needed };
  });
  const allIds = [...new Set(perUser.flatMap(u => [...u.needed]))];
  if (!allIds.length) return;

  // Latest snapshot price per item (last 3h window covers ~3 sweep points).
  // Chunk the IN list — D1 caps bound parameters at 100 per query.
  const since = Date.now() - 3 * 3600 * 1000;
  const latest = new Map();
  for (let i = 0; i < allIds.length; i += 90) {
    const chunk = allIds.slice(i, i + 90);
    const ph = chunk.map(() => '?').join(',');
    const { results } = await env.DB.prepare(
      `SELECT item_id, fair, ask, ts FROM craft_snapshots WHERE item_id IN (${ph}) AND ts >= ?`
    ).bind(...chunk, since).all();
    for (const r of results || []) {
      const cur = latest.get(r.item_id);
      if (!cur || r.ts > cur.ts) latest.set(r.item_id, r);
    }
  }
  const market = new Map();
  for (const [id, r] of latest) {
    const v = r.fair ?? r.ask;
    if (v != null) market.set(id, v);
  }

  const costs = craftCosts(cat, market);
  const now = Date.now();

  for (const u of perUser) {
    const profits = {};
    const matPrices = {};
    for (const id of u.items) {
      const p = bestProfit(id, cat, costs, market);
      if (p != null) profits[id] = Math.round(p);
      for (const r of cat.byResult.get(id) || []) {
        for (const m of r.materials) {
          const v = market.get(m.itemId);
          if (v != null) matPrices[m.itemId] = v;
        }
      }
    }
    if (!Object.keys(profits).length) continue;

    let st = {};
    try { st = JSON.parse((await env.SHOTS.get(`craftalerts:${u.uid}`)) || '{}') || {}; } catch { st = {}; }
    const prevP = st.p || {};
    const prevM = st.m || {};
    const spikes = st.s || {};

    const flips = [];
    const spikeHits = [];
    for (const [id, p] of Object.entries(profits)) {
      const prev = prevP[id];
      if (prev != null && ((prev <= 0 && p > 0) || (prev > 0 && p <= 0))) flips.push({ id, from: prev, to: p });
      let worst = null;
      for (const r of cat.byResult.get(id) || []) {
        for (const m of r.materials) {
          const cur = market.get(m.itemId);
          const old = prevM[m.itemId];
          if (cur != null && old != null && old > 0 && cur >= old * SPIKE) {
            const rise = cur / old - 1;
            if (!worst || rise > worst.rise) worst = { id: m.itemId, rise };
          }
        }
      }
      if (worst && (!spikes[id] || now - spikes[id] > SPIKE_COOLDOWN)) {
        spikes[id] = now;
        spikeHits.push({ id, worst });
      }
    }

    await env.SHOTS.put(`craftalerts:${u.uid}`, JSON.stringify({ p: profits, m: matPrices, s: spikes }));
    if (!flips.length && !spikeHits.length) continue;

    const lines = flips.map(f =>
      f.from <= 0
        ? `${prettyName(f.id)} is now profitable: +${Math.round(f.to)}g per craft`
        : `${prettyName(f.id)} slipped back to ${Math.round(f.to)}g per craft`
    ).concat(spikeHits.map(s =>
      `${prettyName(s.id)}: a material jumped ~${Math.round(s.worst.rise * 100)}% — craft costs up`
    ));
    const summary = lines.slice(0, 3).join(' · ') + (lines.length > 3 ? ` +${lines.length - 3} more` : '');

    try { await notify(env, u.uid, 'craft', `Craft watch: ${summary}.`, `${env.SITE_URL}/crafting`); } catch { /* ignore */ }

    const usr = await env.DB.prepare('SELECT email, email_prefs, display_name FROM users WHERE id = ?').bind(u.uid).first();
    if (usr?.email && emailPref(usr.email_prefs, 'alerts')) {
      try {
        await sendMail(env, usr.email, 'Your watched crafts moved',
          `Hi${usr.display_name ? ` ${usr.display_name}` : ''},\n\n${lines.map(l => `- ${l}`).join('\n')}\n\nSee the crafting board at ${env.SITE_URL}/crafting\n\nYou're getting this because you watch these crafts.`);
      } catch (e) { console.error('craft alert email failed', u.uid, e); }
    }
  }
}
