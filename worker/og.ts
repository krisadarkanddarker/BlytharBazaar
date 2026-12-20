// Link previews for chat apps (Discord, Slack, X...). Their crawlers don't run
// scripts, and most pages here fill themselves in the browser, so a shared
// /kit-builder?kit=... link would only show the generic site card. When a
// preview crawler asks for one of those links, the Worker answers with a small
// HTML page holding Open Graph tags for that exact kit, item, monster or room.
// People and search engines get the normal page.
import { decodeKitPayload, RARITY_CODES } from '../app/lib/kitPayload';

export const SITE_NAME = 'Blythar Bazaar';
export const THEME_COLOR = '#e6c65a';
const DEFAULT_IMAGE = '/logo.png';

// Link-preview crawlers only. Search engines (Googlebot, Bingbot) are left out
// on purpose, so they always index the real page.
const PREVIEW_BOTS = /discordbot|twitterbot|slackbot|slack-imgproxy|facebookexternalhit|facebot|telegrambot|whatsapp|linkedinbot|redditbot|skypeuripreview|embedly|iframely|mastodon|bluesky|cardyb|vkshare|pinterestbot/i;

export function isPreviewBot(ua: string | null): boolean {
  return !!ua && PREVIEW_BOTS.test(ua);
}

export type Card = {
  title: string;
  description: string;
  image?: string | null;
  large?: boolean; // big picture under the text instead of a thumbnail
};

// ddb(path) returns DarkerDB's body for a v2 path (via the site's own proxy) or null.
export type Ddb = (path: string) => Promise<any | null>;
// Minimal D1 surface used here.
export type Db = { prepare(q: string): { bind(...v: unknown[]): { first<T = any>(): Promise<T | null> } } } | undefined;

const RARITY_LABEL: Record<string, string> = Object.fromEntries(
  Object.keys(RARITY_CODES).map(k => [k, k.charAt(0).toUpperCase() + k.slice(1)])
);

// "id.item.felling_axe" -> "Felling Axe"; "id.class.fighter" -> "Fighter"
export function prettyName(id: string | null | undefined): string {
  if (!id) return '';
  return String(id)
    .replace(/^id\.[a-z_]+\./, '')
    .replace(/_\d{4}$/, '')
    .replace(/_/g, ' ')
    .trim()
    .replace(/\b\w/g, c => c.toUpperCase());
}

function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

function list(names: string[], max = 4): string {
  const u = [...new Set(names.filter(Boolean))];
  if (u.length <= max) return u.join(', ');
  return `${u.slice(0, max).join(', ')} +${u.length - max} more`;
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p.catch(() => fallback), new Promise<T>(r => setTimeout(() => r(fallback), ms))]);
}

// ---------- kits ----------

const WEAPON_SLOTS = ['w1main', 'w1off', 'w2main', 'w2off'];
const ARMOR_SLOTS = ['head', 'chest', 'hands', 'legs', 'feet', 'back'];

type KitSummary = { cls: string; weapons: string[]; armor: string[]; perks: string[]; title: string; text: string };

function summariseKit(encoded: string): KitSummary | null {
  const k = decodeKitPayload(encoded);
  if (!k || typeof k.c !== 'string') return null;
  const cls = prettyName(k.c) || 'Adventurer';
  const piece = (slot: string) => k.k?.[slot];
  const weapons = WEAPON_SLOTS.map(s => prettyName(piece(s)?.a)).filter(Boolean);
  const armor = ARMOR_SLOTS.map(s => prettyName(piece(s)?.a)).filter(Boolean);
  const perks = (Array.isArray(k.p) ? k.p : []).map(prettyName);
  const rarities = Object.values(k.k || {}).map(p => p?.r).filter(Boolean) as string[];
  const order = Object.keys(RARITY_CODES);
  const top = rarities.sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
  const title = weapons.length ? `${cls} kit: ${list(weapons, 2)}` : `${cls} kit`;
  const parts: string[] = [];
  if (armor.length) parts.push(`Armor: ${list(armor)}`);
  if (perks.length) parts.push(`Perks: ${list(perks)}`);
  if (top) parts.push(`Gear up to ${RARITY_LABEL[top] || top}`);
  return { cls, weapons, armor, perks, title, text: parts.join(' · ') };
}

async function classIcon(ddb: Ddb, classId: string | undefined): Promise<string | null> {
  if (!classId) return null;
  const list = await ddb('v2/classes?limit=50&locale=en');
  const row = Array.isArray(list) ? list.find((c: any) => c?.id === classId) : null;
  return row?.icon_url || null;
}

type PublishedKit = { name: string; description: string | null; gear_score: number | null; cost: number | null; tags: string | null; author: string | null };

async function publishedKit(db: Db, payload: string): Promise<PublishedKit | null> {
  if (!db) return null;
  try {
    return await db.prepare(
      `SELECT k.name, k.description, k.gear_score, k.cost, k.tags, u.display_name AS author
       FROM published_kits k LEFT JOIN users u ON u.id = k.user_id WHERE k.payload = ? ORDER BY k.created_at DESC LIMIT 1`
    ).bind(payload).first<PublishedKit>();
  } catch { return null; }
}

async function kitCard(sp: URLSearchParams, ddb: Ddb, db: Db): Promise<Card | null> {
  const enc = sp.get('kit');
  if (!enc) return null;
  const s = summariseKit(enc);
  if (!s) return null;
  // Site links carry the stored (URI-encoded) payload; a hand-made link may carry raw JSON.
  const stored = enc.trim().startsWith('{') ? encodeURIComponent(enc) : enc;
  const [pub, icon] = await Promise.all([publishedKit(db, stored), classIcon(ddb, decodeKitPayload(enc)?.c)]);
  if (pub) {
    let tags: string[] = [];
    try { const t = JSON.parse(pub.tags || '[]'); if (Array.isArray(t)) tags = t.map(String); } catch { /* ignore */ }
    const facts = [s.cls];
    if (pub.gear_score) facts.push(`Gear score ${pub.gear_score}`);
    if (pub.cost) facts.push(`${Number(pub.cost).toLocaleString('en-US')} gold`);
    if (tags.length) facts.push(tags.slice(0, 4).join(', '));
    const lead = pub.description ? clip(pub.description, 160) + ' ' : '';
    return {
      title: clip(pub.name || s.title, 90),
      description: clip(`${lead}${facts.join(' · ')}${pub.author ? ` · by ${pub.author}` : ''}`, 280),
      image: icon,
    };
  }
  return { title: clip(s.title, 90), description: clip(s.text || 'A Dark and Darker loadout built in the Kit Builder.', 280), image: icon };
}

// ---------- combat sim ----------

async function monster(ddb: Ddb, id: string): Promise<{ name: string; icon: string | null }> {
  const m = await ddb(`v2/monsters/${encodeURIComponent(id)}?locale=en`);
  return { name: m?.name || prettyName(id.replace(/_(common|elite|nightmare|normal)$/, '')), icon: m?.icon_url || null };
}

async function simCard(sp: URLSearchParams, ddb: Ddb): Promise<Card | null> {
  const atk = sp.get('kit') ? summariseKit(sp.get('kit')!) : null;
  const def = sp.get('defkit') ? summariseKit(sp.get('defkit')!) : null;
  const mob = sp.get('mob');
  if (!atk && !def && !mob) return null;
  const who = (k: KitSummary | null) => (k ? (k.weapons.length ? `${k.cls} (${list(k.weapons, 2)})` : k.cls) : 'Your kit');
  if (def) {
    return {
      title: clip(`${who(atk)} vs ${who(def)}`, 90),
      description: 'A Combat Sim matchup between two Dark and Darker builds. Open it to see damage per swing and hits to kill on each side.',
      image: await classIcon(ddb, decodeKitPayload(sp.get('kit') || sp.get('defkit')!)?.c),
    };
  }
  if (mob) {
    const m = await monster(ddb, mob);
    return {
      title: clip(`${who(atk)} vs ${m.name}`, 90),
      description: `How many hits does it take to kill a ${m.name}? Open the Combat Sim to see damage per swing and hits to kill with real stat math.`,
      image: m.icon,
    };
  }
  return {
    title: clip(`Combat Sim: ${who(atk)}`, 90),
    description: 'Test this Dark and Darker build against any monster or rival kit in the Combat Sim.',
    image: await classIcon(ddb, decodeKitPayload(sp.get('kit')!)?.c),
  };
}

// ---------- items ----------

async function itemInfo(ddb: Ddb, archetype: string, rarity: string | null) {
  const code = (rarity && RARITY_CODES[rarity]) || null;
  const body = code ? await ddb(`v2/items/${encodeURIComponent(`${archetype}_${code}`)}?locale=en`) : null;
  return { name: body?.name || prettyName(archetype), icon: body?.icon_url || null, rarity: rarity && RARITY_LABEL[rarity] };
}

async function itemCheckCard(sp: URLSearchParams, ddb: Ddb): Promise<Card | null> {
  const arch = sp.get('item');
  if (!arch || !/^id\.item\.[a-z0-9_]+$/i.test(arch)) return null;
  const rarity = sp.get('rarity');
  const it = await itemInfo(ddb, arch, rarity);
  const rolls: string[] = [];
  for (const [k, v] of sp.entries()) {
    if (k === 'item' || k === 'rarity') continue;
    const n = parseFloat(v);
    if (!isNaN(n) && /^[a-z0-9_]+$/i.test(k)) rolls.push(`${n > 0 ? '+' : ''}${n} ${prettyName(k)}`);
  }
  const label = `${it.rarity ? it.rarity + ' ' : ''}${it.name}`;
  return {
    title: clip(rolls.length ? `${label} with ${list(rolls, 3)}` : label, 90),
    description: `What is this ${label} worth? Item Check shows its stat rolls, rarity bands, live market value and where it drops.`,
    image: it.icon,
  };
}

async function marketCard(sp: URLSearchParams, ddb: Ddb): Promise<Card | null> {
  const arch = sp.get('item');
  if (!arch || !/^id\.item\.[a-z0-9_]+$/i.test(arch)) return null;
  const it = await itemInfo(ddb, arch, sp.get('rarity'));
  const label = `${it.rarity ? it.rarity + ' ' : ''}${it.name}`;
  return {
    title: clip(`${label} on the Live Market`, 90),
    description: `Live Dark and Darker listings for ${label}, with fair-value estimates and price history.`,
    image: it.icon,
  };
}

// ---------- compendium ----------

async function compendiumCard(sp: URLSearchParams, ddb: Ddb): Promise<Card | null> {
  const open = sp.get('open');
  if (open) {
    const m = await monster(ddb, open);
    return {
      title: clip(`${m.name} - Compendium`, 90),
      description: `${m.name} stats by grade, loot drops and where it spawns in Dark and Darker.`,
      image: m.icon,
    };
  }
  const c = sp.get('c');
  if (c) {
    const body = await ddb(`v2/containers/${encodeURIComponent(c)}?locale=en`);
    const name = body?.name || prettyName(c);
    return {
      title: clip(`${name} - Compendium`, 90),
      description: `What drops from a ${name} in Dark and Darker, and where to find one.`,
      image: body?.icon_url || null,
    };
  }
  return null;
}

// ---------- dungeon map ----------

async function mapCard(sp: URLSearchParams, ddb: Ddb): Promise<Card | null> {
  const mapId = sp.get('map');
  if (!mapId) return null;
  const d = await ddb(`v2/maps/${encodeURIComponent(mapId)}?locale=en`);
  const mapName = d?.name || prettyName(mapId);
  const roomId = sp.get('room');
  const focus = sp.get('focus');
  const floor = sp.get('floor');
  const where = `${mapName}${floor ? `, floor ${floor}` : ''}`;
  if (roomId) {
    const room = Array.isArray(d?.modules) ? d.modules.find((m: any) => m?.id === roomId) : null;
    const roomName = room?.name || prettyName(roomId);
    return {
      title: clip(`${roomName} - ${mapName}`, 90),
      description: `Chests, shrines, monsters and spawns in ${roomName} on ${where}. Open it on the Blythar Bazaar Dungeon Map.`,
      image: room?.has_image !== false ? room?.image_url || null : null,
      large: !!room?.image_url,
    };
  }
  if (focus) {
    return {
      title: clip(`Where to find ${focus} on ${mapName}`, 90),
      description: `Every room on ${where} with ${focus}, marked on the Blythar Bazaar Dungeon Map.`,
    };
  }
  return {
    title: clip(`${mapName} - Dungeon Map`, 90),
    description: `Search ${where} room by room for chests, shrines, portals, ores and bosses.`,
  };
}

// ---------- announcements ----------

async function announcementCard(id: string, db: Db): Promise<Card | null> {
  if (!db || !/^[0-9A-Za-z_-]{1,40}$/.test(id)) return null;
  let row: { author: string | null; content: string | null; image: string | null } | null = null;
  try {
    row = await db.prepare('SELECT author, content, image_url AS image FROM discord_announcements WHERE discord_id = ?').bind(id).first();
  } catch { return null; }
  if (!row) return null;
  // Strip Discord markdown and mentions so the card reads as plain text.
  const text = String(row.content || '')
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/<[@#][!&]?\d+>/g, '')
    .replace(/[*_~`>|#]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  const image = row.image && /^https:\/\//.test(row.image) ? row.image : null;
  return {
    title: clip(`Announcement${row.author ? ` from ${row.author}` : ''}`, 90),
    description: clip(text || 'News from Blythar Bazaar.', 280),
    image,
    large: !!image,
  };
}

// ---------- entry ----------

export async function previewCard(url: URL, ddb: Ddb, db: Db): Promise<Card | null> {
  const sp = url.searchParams;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const build = (): Promise<Card | null> => {
    switch (path) {
      case '/kit-builder': return kitCard(sp, ddb, db);
      case '/sim': return simCard(sp, ddb);
      case '/item-check': return itemCheckCard(sp, ddb);
      case '/market': return marketCard(sp, ddb);
      case '/compendium': return compendiumCard(sp, ddb);
      case '/map': return mapCard(sp, ddb);
    }
    const a = /^\/announcements\/([^/]+)$/.exec(path);
    if (a) return announcementCard(decodeURIComponent(a[1]), db);
    return Promise.resolve(null);
  };
  // Never keep a crawler waiting long: past this, fall through to the normal page.
  return withTimeout(build(), 4000, null);
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function cardHtml(card: Card, pageUrl: URL): string {
  const image = card.image ? new URL(card.image, pageUrl.origin).toString() : new URL(DEFAULT_IMAGE, pageUrl.origin).toString();
  const large = !!card.image && !!card.large;
  const title = esc(card.title);
  const desc = esc(card.description);
  const url = esc(pageUrl.toString());
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${title} · ${SITE_NAME}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="${THEME_COLOR}">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="${large ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${esc(image)}">
</head><body><h1>${title}</h1><p>${desc}</p><p><a href="${url}">Open on ${SITE_NAME}</a></p></body></html>`;
}
