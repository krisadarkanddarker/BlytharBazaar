// Quest Log data layer: all quests from DarkerDB (paginated, ~484 total),
// objective text/links into map + compendium + market, and a personal
// checklist persisted locally and synced to the account.

/* eslint-disable @typescript-eslint/no-explicit-any */

export type QuestObjective = {
  id: string;
  content_type: string; // explore | fetch | use_item | kill | props | survive
  content_count: number;
  target_kind?: string;
  target_archetype?: string;
  target_name?: string;
  props_type?: string;
  icon_url?: string;
  dungeon_tags?: string[];
  floors?: number[];
};

export type QuestRewardEntry = {
  type: string; // item | experience | affinity
  count: number;
  item_id?: string;
  icon_url?: string;
  merchant_id?: string;
};

export type Quest = {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon_url?: string;
  chapter_id?: string;
  chapter_title?: string;
  order: number;
  objectives: QuestObjective[];
  rewards: { entries: QuestRewardEntry[] }[];
  is_repeatable: boolean;
  is_daily: boolean;
  patch_name?: string;
  is_new?: boolean;
  is_changed?: boolean;
};

async function ddb(path: string): Promise<any> {
  const r = await fetch(`/api/ddb/${path}`);
  if (!r.ok) throw new Error(`DarkerDB returned ${r.status}`);
  return r.json();
}

let questPromise: Promise<Quest[]> | null = null;

// Fetch every quest page (API caps at 50/page, cursor-paginated). Pages are
// delivered through the server cache, so repeat visits are cheap.
export function loadQuests(onProgress?: (done: number, total: number) => void): Promise<Quest[]> {
  if (!questPromise) {
    questPromise = (async () => {
      const all: Quest[] = [];
      let cursor: string | null = null;
      for (let p = 0; p < 15; p++) {
        const j = await ddb(`v2/quests?limit=50&locale=en${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        const body = j?.body || [];
        all.push(...body);
        onProgress?.(all.length, j?.pagination?.total || all.length);
        const next: string | null = j?.pagination?.next || null;
        if (!next || next === cursor || !body.length) break;
        cursor = next;
      }
      return all;
    })();
    questPromise.catch(() => { questPromise = null; });
  }
  return questPromise;
}

// ---------- merchants ----------
// DarkerDB never sets is_daily — cadence lives in the quest id
// (<merchant>_daily_NN, _weekly_NN, _seasonal_NN). The Dealmaker's quests
// are the daily-rotation pool and carry no marker.
export type QuestCadence = 'daily' | 'weekly' | 'seasonal' | 'quest';

export function questCadence(q: Quest): QuestCadence {
  const slug = (q.id || '').replace(/^id\.quest\./, '');
  if (/_weekly_\d+$/.test(slug)) return 'weekly';
  if (/_daily_\d+$/.test(slug) || slug.startsWith('dealmaker_')) return 'daily';
  if (/_seasonal_\d+$/.test(slug)) return 'seasonal';
  return 'quest';
}
export const isDaily = (q: Quest) => questCadence(q) === 'daily';
export const isWeekly = (q: Quest) => questCadence(q) === 'weekly';

// Event merchants not currently in the game. Nicholas (Nick) is the only
// seasonal merchant around right now — hide everyone else and their
// quests until their event returns.
export const ACTIVE_SEASONAL_MERCHANT = 'id.merchant.nicholas';
const OFFSEASON_MERCHANTS = new Set([
  'id.merchant.krampus', 'id.merchant.valentine', 'id.merchant.pumpkin_man',
  'id.merchant.nightmare_mummy', 'id.merchant.skeleton_footman', 'id.merchant.cockatrice',
]);

// Quests to hide entirely: seasonal-cadence quests (event content) and
// everything from merchants whose event isn't running.
export function isHiddenQuest(q: Quest, merchants: Merchant[]): boolean {
  if (questCadence(q) === 'seasonal' && questMerchantId(q, merchants) !== ACTIVE_SEASONAL_MERCHANT) return true;
  return OFFSEASON_MERCHANTS.has(questMerchantId(q, merchants));
}

export type Merchant = { id: string; name: string; icon_url?: string; display_order?: number };

let merchantPromise: Promise<Merchant[]> | null = null;

// The merchant list is small (~27 rows). If it fails the page still works:
// merchants are then named from their ids.
export function loadMerchants(): Promise<Merchant[]> {
  if (!merchantPromise) {
    merchantPromise = ddb('v2/merchants?limit=100&locale=en')
      .then(j => ((j?.body || []) as any[]).map(m => ({
        id: String(m.id), name: String(m.name || prettyId(m.id)), icon_url: m.icon_url, display_order: m.display_order,
      })))
      .catch(() => { merchantPromise = null; return [] as Merchant[]; });
  }
  return merchantPromise;
}

// Quest ids are id.quest.<merchant>_NN (also _daily_NN, _seasonal_NN,
// _final_NN, _tuto_NN). A few quest prefixes differ from the merchant id.
const MERCHANT_ALIASES: Record<string, string> = {
  jack_o_lantern: 'id.merchant.pumpkin_man',
};

export const OTHER_MERCHANT = 'other';

export function questMerchantId(q: Quest, merchants: Merchant[]): string {
  const slug = (q.id || '').replace(/^id\.quest\./, '');
  for (const [prefix, mid] of Object.entries(MERCHANT_ALIASES)) {
    if (slug === prefix || slug.startsWith(prefix + '_')) return mid;
  }
  // Longest merchant id that prefixes the quest id (goblin_merchant before goblin).
  let best = '';
  for (const m of merchants) {
    const short = m.id.replace(/^id\.merchant\./, '');
    if ((slug === short || slug.startsWith(short + '_')) && short.length > best.length) best = short;
  }
  if (best) return `id.merchant.${best}`;
  const aff = rewardEntries(q).find(e => e.type === 'affinity' && e.merchant_id)?.merchant_id;
  if (aff) return aff;
  if (q.icon_url) {
    const byIcon = merchants.find(m => m.icon_url && m.icon_url === q.icon_url);
    if (byIcon) return byIcon.id;
  }
  if (!merchants.length) {
    const guess = slug.replace(/(_(daily|seasonal|final|tuto))?_\d+$/, '');
    if (guess && guess !== slug) return `id.merchant.${guess}`;
  }
  return OTHER_MERCHANT;
}

export function merchantName(id: string, merchants: Merchant[]): string {
  if (id === OTHER_MERCHANT) return 'Other';
  return merchants.find(m => m.id === id)?.name || prettyId(id);
}

// ---------- unlock path ----------
// In the quest list, chapter_id is the quest that must be finished first
// (DarkerDB: "prerequisite chain pointer"; the merchant detail calls the
// same id "requires"). chapter_title is that quest's title.

export function requiredQuestId(q: Quest): string | null {
  const c = q.chapter_id || '';
  return c.startsWith('id.quest.') && c !== q.id ? c : null;
}

export type QuestGraph = {
  byId: Map<string, Quest>;
  prereq: Map<string, string>;        // quest -> required quest (present in the list)
  missingPrereq: Map<string, string>; // quest -> required quest id not in the list
  children: Map<string, string[]>;    // quest -> quests it unlocks
  depth: Map<string, number>;         // steps from the start of its chain
};

export function buildQuestGraph(quests: Quest[]): QuestGraph {
  const byId = new Map(quests.map(q => [q.id, q] as const));
  const prereq = new Map<string, string>();
  const missingPrereq = new Map<string, string>();
  const children = new Map<string, string[]>();
  for (const q of quests) {
    const r = requiredQuestId(q);
    if (!r) continue;
    if (byId.has(r)) {
      prereq.set(q.id, r);
      const l = children.get(r) || [];
      l.push(q.id);
      children.set(r, l);
    } else {
      missingPrereq.set(q.id, r);
    }
  }
  const depth = new Map<string, number>();
  for (const q of quests) {
    // Walk up with a guard so a bad loop in the data can't hang the page.
    let d = 0;
    let cur = q.id;
    const seen = new Set<string>([cur]);
    while (prereq.has(cur)) {
      cur = prereq.get(cur)!;
      if (seen.has(cur)) break;
      seen.add(cur);
      d++;
    }
    depth.set(q.id, d);
  }
  return { byId, prereq, missingPrereq, children, depth };
}

// Quests that must be done before this one, first quest of the chain first.
export function prereqChain(g: QuestGraph, id: string): Quest[] {
  const out: Quest[] = [];
  const seen = new Set<string>([id]);
  let cur = g.prereq.get(id);
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const q = g.byId.get(cur);
    if (q) out.unshift(q);
    cur = g.prereq.get(cur);
  }
  return out;
}

// Every quest that depends on this one, directly or further down.
export function dependents(g: QuestGraph, id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  const stack = [...(g.children.get(id) || [])];
  while (stack.length) {
    const c = stack.pop()!;
    if (seen.has(c)) continue;
    seen.add(c);
    out.push(c);
    stack.push(...(g.children.get(c) || []));
  }
  return out;
}

export type QuestState = 'done' | 'available' | 'locked';

export function questState(g: QuestGraph, log: QuestProgress, id: string): QuestState {
  if (log[id]?.d) return 'done';
  const r = g.prereq.get(id);
  if (r && !log[r]?.d) return 'locked';
  return 'available';
}

// Sorts quests the way they unlock: DarkerDB's own order first, then any quest
// whose earlier quest is in the same list is moved after that quest.
export function unlockOrder(g: QuestGraph, list: Quest[]): Quest[] {
  const base = [...list].sort((a, b) =>
    (a.order ?? 0) - (b.order ?? 0) || (g.depth.get(a.id) ?? 0) - (g.depth.get(b.id) ?? 0) || a.id.localeCompare(b.id));
  const inList = new Set(base.map(q => q.id));
  const placed = new Set<string>();
  const out: Quest[] = [];
  const rest = [...base];
  while (rest.length) {
    // the first quest in DarkerDB order whose earlier quest is already placed
    let i = rest.findIndex(q => {
      const req = g.prereq.get(q.id);
      return !req || req === q.id || !inList.has(req) || placed.has(req);
    });
    if (i < 0) i = 0; // loop in the data: keep the base order
    const [q] = rest.splice(i, 1);
    out.push(q); placed.add(q.id);
  }
  return out;
}

// Marking a quest complete also completes the quests before it, as the game
// only offers a quest once its chain is done.
export function completeWithPrereqs(log: QuestProgress, g: QuestGraph, id: string): QuestProgress {
  const next = { ...log };
  for (const qid of [...prereqChain(g, id).map(q => q.id), id]) {
    next[qid] = { ...(next[qid] || {}), d: 1 };
  }
  return next;
}

// Unmarking a quest also unmarks the done quests that need it.
export function uncompleteWithDependents(log: QuestProgress, g: QuestGraph, id: string): QuestProgress {
  const next = { ...log };
  for (const qid of [id, ...dependents(g, id)]) {
    if (!next[qid]?.d) continue;
    const cur = { ...next[qid] };
    delete cur.d;
    next[qid] = cur;
  }
  return next;
}

// ---------- display helpers ----------

export const prettyId = (id: string | undefined | null): string => {
  if (!id) return '';
  return id
    .replace(/^id\.(item|monster|props|merchant|dungeon|module|quest|reward)\./, '')
    .replace(/_(common|elite|nightmare|normal|random|on|off)$/g, '')
    .replace(/_\d{4}$/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
};

// Dungeon tag (id.dungeon.crypts) -> map family type + display name.
// "goblin" covers two maps; the map page's family view handles the split,
// so we link the family's normal-mode map id.
const DUNGEON_MAPS: Record<string, { type: string; name: string; mapId: string }> = {
  'id.dungeon.crypts': { type: 'crypts', name: 'The Forgotten Castle', mapId: 'id.map.crypts_n' },
  'id.dungeon.ice_cavern': { type: 'ice_cavern', name: 'The Frost Mountain', mapId: 'id.map.ice_cavern_n' },
  'id.dungeon.goblin': { type: 'goblin', name: 'The Ashen Range', mapId: 'id.map.goblin_n' },
  'id.dungeon.ruins': { type: 'ruins', name: 'The Forgotten Castle', mapId: 'id.map.ruins_n' },
  'id.dungeon.ship_graveyard': { type: 'ship_graveyard', name: 'The Blue Maelstrom', mapId: 'id.map.ship_graveyard_n' },
};

export function dungeonInfo(tag: string | undefined) {
  return tag ? DUNGEON_MAPS[tag] : undefined;
}
export function allDungeons() {
  return Object.entries(DUNGEON_MAPS).map(([tag, d]) => ({ tag, ...d }));
}

export const mapLink = (tag: string | undefined, floor?: number) => {
  const d = dungeonInfo(tag);
  if (!d) return null;
  // The map page opens a specific floor via ?floor= when supported; map id
  // selects the family/mode.
  return floor != null ? `/map?map=${d.mapId}&floor=${floor}` : `/map?map=${d.mapId}`;
};

// Item id helpers: reward/fetch ids may carry a _NNNN rarity suffix.
const RARITY_NAME: Record<number, string> = {
  1001: 'poor', 2001: 'common', 3001: 'uncommon', 4001: 'rare',
  5001: 'epic', 6001: 'legendary', 7001: 'unique', 8001: 'artifact',
};
export function splitItemId(itemId: string): { archetype: string; rarity?: string; full: string } {
  const m = /_(\d{4})$/.exec(itemId || '');
  if (m && RARITY_NAME[Number(m[1])]) {
    return { archetype: itemId.slice(0, m.index), rarity: RARITY_NAME[Number(m[1])], full: itemId };
  }
  return { archetype: itemId, full: itemId };
}

export function itemCheckLink(itemId: string): string | null {
  const { archetype, rarity } = splitItemId(itemId);
  if (!rarity) return null; // item-check needs a rarity; market covers the rest
  return `/item-check?item=${encodeURIComponent(archetype)}&rarity=${rarity}`;
}
export function marketLink(itemId: string): string {
  return `/market?item=${encodeURIComponent(itemId)}`;
}
export function monsterLink(monsterId: string): string {
  return `/compendium?tab=monsters&open=${encodeURIComponent(monsterId)}`;
}

// One objective -> { text, hint, links: [{label, href}] }
export function objectiveView(o: QuestObjective): { text: string; hint?: string; links: { label: string; href: string }[] } {
  const n = o.content_count || 1;
  const links: { label: string; href: string }[] = [];
  const tags = o.dungeon_tags || [];
  const firstTag = tags[0];
  const dname = dungeonInfo(firstTag)?.name;
  const floorTxt = o.floors?.length ? ` (floor${o.floors.length > 1 ? 's' : ''} ${o.floors.join(', ')})` : '';
  const map = mapLink(firstTag, o.floors?.[0]);
  if (map && firstTag) links.push({ label: `Map: ${dungeonInfo(firstTag)!.name}`, href: map });

  switch (o.content_type) {
    case 'explore':
      return {
        text: `Explore ${dname || 'the dungeon'}${floorTxt}${n > 1 ? ` ×${n}` : ''}`,
        links,
      };
    case 'kill': {
      const name = prettyId(o.target_archetype) || o.target_name || 'target';
      if (o.target_archetype) links.unshift({ label: name, href: monsterLink(o.target_archetype) });
      return { text: `Defeat ${name}${n > 1 ? ` ×${n}` : ''}`, hint: dname, links };
    }
    case 'fetch': {
      const id = o.target_archetype || '';
      const name = prettyId(id) || 'item';
      if (id) links.push({ label: 'Market', href: marketLink(id) });
      const ic = id ? itemCheckLink(id) : null;
      if (ic) links.push({ label: 'Item Check', href: ic });
      return { text: `Fetch ${name}${n > 1 ? ` ×${n}` : ''}`, links };
    }
    case 'use_item': {
      const id = o.target_archetype || '';
      const name = prettyId(id) || 'item';
      if (id) links.push({ label: 'Market', href: marketLink(id) });
      return { text: `Use ${name}${n > 1 ? ` ×${n}` : ''}`, links };
    }
    case 'props':
      return {
        text: `${o.props_type === 'interact' ? 'Interact with' : 'Use'} ${o.target_name || prettyId(o.target_archetype) || 'object'}${n > 1 ? ` ×${n}` : ''}`,
        hint: dname, links,
      };
    case 'survive':
      return { text: `Survive ${dname || 'the dungeon'}${n > 1 ? ` ×${n}` : ''}`, hint: floorTxt.trim() || undefined, links };
    default:
      return { text: `${prettyId(o.content_type)} ${prettyId(o.target_archetype) || ''}${n > 1 ? ` ×${n}` : ''}`, links };
  }
}

export function rewardEntries(q: Quest): QuestRewardEntry[] {
  return (q.rewards || []).flatMap(r => r.entries || []);
}

export function rewardName(e: QuestRewardEntry): string {
  if (e.type === 'experience') return `${e.count} XP`;
  if (e.type === 'affinity') return `${e.count} affinity${e.merchant_id ? ` — ${prettyId(e.merchant_id)}` : ''}`;
  return prettyId(e.item_id) || 'Item';
}

export function rewardLinks(e: QuestRewardEntry): { label: string; href: string }[] {
  if (e.type !== 'item' || !e.item_id) return [];
  const links = [{ label: 'Market', href: marketLink(e.item_id) }];
  const ic = itemCheckLink(e.item_id);
  if (ic) links.push({ label: 'Item Check', href: ic });
  return links;
}

// ---------- personal checklist ----------

export const QUEST_LOG_KEY = 'bb_quest_log';
// questId -> { d?: 1 (done), o?: { objectiveId: 1 } }
export type QuestProgress = Record<string, { d?: number; o?: Record<string, number> }>;

export function loadQuestLog(): QuestProgress {
  try { if (typeof localStorage === 'undefined') return {}; return JSON.parse(localStorage.getItem(QUEST_LOG_KEY) || '{}') || {}; } catch { return {}; }
}

const DATA_API = '/rooms/api/me/data/questlog';
let synced = false;

function sendQuestLog(v: QuestProgress) {
  const body = JSON.stringify({ value: v });
  fetch(DATA_API, {
    // keepalive lets the save finish as the page closes; browsers cap it at 64 KB
    method: 'PUT', credentials: 'include', keepalive: body.length < 60000,
    headers: { 'content-type': 'application/json' },
    body,
  }).catch(() => { /* offline or signed out */ });
}

// Ticking several objectives in a row saves once, a moment after the last tick
// (or straight away if the page is closed first).
let pendingQuestLog: QuestProgress | null = null;
let questLogTimer: ReturnType<typeof setTimeout> | null = null;
function flushQuestLog() {
  if (questLogTimer) { clearTimeout(questLogTimer); questLogTimer = null; }
  if (pendingQuestLog) { const v = pendingQuestLog; pendingQuestLog = null; sendQuestLog(v); }
}
function pushQuestLog(v: QuestProgress) {
  pendingQuestLog = v;
  if (questLogTimer) clearTimeout(questLogTimer);
  questLogTimer = setTimeout(flushQuestLog, 1500);
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', flushQuestLog);

export async function syncQuestLog() {
  if (synced || typeof window === 'undefined') return;
  synced = true;
  try {
    const { getMe } = await import('./account');
    const me = await getMe();
    if (!me) return;
    const r = await fetch(DATA_API, { credentials: 'include' });
    if (!r.ok) return;
    const d = await r.json();
    const remote = (d.value && typeof d.value === 'object' && !Array.isArray(d.value)) ? d.value as QuestProgress : null;
    const local = loadQuestLog();
    if (remote && Object.keys(remote).length) {
      // Union merge per quest: done flags OR'd, objective checks OR'd.
      const merged: QuestProgress = { ...local };
      for (const [qid, rv] of Object.entries(remote)) {
        const lv = merged[qid] || {};
        merged[qid] = {
          d: (lv.d || rv.d) ? 1 : undefined,
          o: { ...(lv.o || {}), ...(rv.o || {}) },
        };
      }
      const changed = JSON.stringify(merged) !== JSON.stringify(local);
      if (changed) {
        try { localStorage.setItem(QUEST_LOG_KEY, JSON.stringify(merged)); } catch { /* ignore */ }
        window.dispatchEvent(new Event('quest-log-changed'));
      }
      if (JSON.stringify(merged) !== JSON.stringify(remote)) pushQuestLog(merged);
    } else if (Object.keys(local).length) {
      pushQuestLog(local);
    }
  } catch { /* offline */ }
}

export function saveQuestLog(v: QuestProgress) {
  try { localStorage.setItem(QUEST_LOG_KEY, JSON.stringify(v)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('quest-log-changed'));
  import('./account').then(({ getMe }) => getMe()).then(me => { if (me) pushQuestLog(v); }).catch(() => {});
}

export function toggleObjective(log: QuestProgress, questId: string, objId: string): QuestProgress {
  const cur = { ...(log[questId] || {}) };
  const o = { ...(cur.o || {}) };
  if (o[objId]) delete o[objId]; else o[objId] = 1;
  cur.o = o;
  return { ...log, [questId]: cur };
}

export function toggleQuestDone(log: QuestProgress, questId: string): QuestProgress {
  const cur = { ...(log[questId] || {}) };
  if (cur.d) delete cur.d; else cur.d = 1;
  return { ...log, [questId]: cur };
}

export function questProgress(q: Quest, log: QuestProgress): { done: number; total: number; pct: number } {
  const objs = q.objectives || [];
  const checks = log[q.id]?.o || {};
  const done = objs.filter(o => checks[o.id]).length;
  return { done, total: objs.length, pct: objs.length ? done / objs.length : 0 };
}
