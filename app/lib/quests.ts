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

function pushQuestLog(v: QuestProgress) {
  fetch(DATA_API, {
    method: 'PUT', credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: v }),
  }).catch(() => { /* offline or signed out */ });
}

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
