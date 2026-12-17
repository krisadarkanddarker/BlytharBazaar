// Pure helpers for the dungeon map page (/map). No React here, so they can be
// tested with plain Node. All data comes from DarkerDB through /api/ddb.

export type Category =
  | 'exits' | 'shrines' | 'chests' | 'special' | 'ores' | 'herbs' | 'loot'
  | 'breakables' | 'bosses' | 'monsters' | 'traps' | 'doors' | 'other' | 'decor';

export const CATEGORIES: { key: Category; label: string; color: string; on: boolean }[] = [
  { key: 'exits', label: 'Portals & exits', color: '#38bdf8', on: true },
  { key: 'shrines', label: 'Shrines & altars', color: '#4ade80', on: true },
  { key: 'special', label: 'Ornate chests & hoards', color: '#facc15', on: true },
  { key: 'chests', label: 'Chests', color: '#e6a95a', on: true },
  { key: 'bosses', label: 'Bosses', color: '#f43f5e', on: true },
  { key: 'monsters', label: 'Monsters', color: '#f87171', on: true },
  { key: 'ores', label: 'Ores', color: '#a8a29e', on: true },
  { key: 'herbs', label: 'Herbs & plants', color: '#86efac', on: true },
  { key: 'loot', label: 'Loose loot', color: '#c4b5fd', on: true },
  { key: 'traps', label: 'Traps', color: '#fb923c', on: true },
  { key: 'doors', label: 'Doors, levers & keys', color: '#93c5fd', on: true },
  { key: 'breakables', label: 'Pots, barrels & crates', color: '#d6b98c', on: false },
  { key: 'other', label: 'Other spawns', color: '#cbd5e1', on: false },
  { key: 'decor', label: 'Lights & decor', color: '#6b7280', on: false },
];

export type SpawnRow = {
  spawn_id?: string;
  variant?: string;
  position?: { x: number; y: number; z?: number };
  spawn?: { id?: string; type?: string; props_id?: string; monster_id?: string };
};

export type Marker = {
  key: string;
  category: Category;
  name: string;
  note?: string;
  x: number;
  y: number;
  z: number;
  variant: string;
  spawnerId: string;
  propsId?: string;
  monsterId?: string;
};

const has = (s: string, words: string[]) => words.some(w => s.includes(w));

// Strip id prefixes and grade suffixes, then title-case: "id.props.floor_portal" -> "Floor Portal".
export function prettyId(id: string | undefined | null): string {
  if (!id) return '';
  let s = id
    .replace(/^id\.(props|monster|spawner|container|shrine|item|module)\./, '')
    .replace(/^new_/, '')
    .replace(/^(props|monster|loot_drop)_/, '')
    .replace(/_(common|elite|nightmare|normal|random|on|off)$/g, '')
    .replace(/_\d+$/, '')
    .replace(/_/g, ' ')
    .trim();
  s = s.replace(/\b\w/g, c => c.toUpperCase());
  return s;
}

// Base monster id without grade suffix, used to match a spawn to a floor's boss list.
export const baseMonster = (id: string) => id.replace(/_(common|elite|nightmare|normal)$/, '');

export function classify(row: SpawnRow, bossIds: Set<string>): { category: Category; name: string; note?: string } {
  const sp = row.spawn || {};
  const spawner = (sp.id || row.spawn_id || '').toLowerCase();
  const props = (sp.props_id || '').toLowerCase();
  const monster = (sp.monster_id || '').toLowerCase();
  const hay = `${spawner} ${props} ${monster}`;
  const type = (sp.type || '').toLowerCase();

  // Chest slots that can roll a mimic report the mimic as the monster.
  if (has(spawner, ['chest']) && (type === 'monster' || monster.includes('mimic'))) {
    const special = has(hay, ['ornate', 'golden', 'marvelous', 'lions_head', 'special', 'hoard']);
    return { category: special ? 'special' : 'chests', name: prettyId(props || spawner) || 'Chest', note: 'Can be a mimic' };
  }
  if (type === 'monster' || monster) {
    const isBoss = monster && (bossIds.has(baseMonster(monster)) || bossIds.has(monster));
    return { category: isBoss ? 'bosses' : 'monsters', name: prettyId(monster || spawner) };
  }
  const name = prettyId(props || spawner);
  if (has(hay, ['lamp', 'torch', 'candle', 'roaster', 'brazier', 'chandelier', 'module_connector', 'light', 'fire_pit', 'campfire'])) return { category: 'decor', name };
  if (has(hay, ['portal', 'escape', 'stair', 'exit', 'rope', 'ladder', 'down_hole'])) return { category: 'exits', name };
  if (has(hay, ['shrine', 'statue', 'fountain', 'altar'])) return { category: 'shrines', name };
  if (has(hay, ['spike', 'trap', 'saw', 'pendulum', 'blade', 'arrow', 'explosive', 'flame_jet', 'pressure_plate'])) return { category: 'traps', name };
  if (has(hay, ['door', 'lever', 'gate', 'barricate', 'barricade', 'switch', 'key'])) return { category: 'doors', name };
  if (has(hay, ['ore_', '_ore'])) return { category: 'ores', name };
  if (has(hay, ['ornate', 'golden', 'marvelous', 'lions_head', 'hoard', 'chest_special'])) return { category: 'special', name };
  if (has(hay, ['chest', 'coffin', 'casket', 'sarcophagus'])) return { category: 'chests', name };
  if (has(hay, ['rose', 'weed', 'leaf', 'mushroom', 'flower', 'herb', 'troll_pelt', 'ash_tree', 'coral', 'barnacle', 'clam'])) return { category: 'herbs', name };
  if (has(hay, ['pot', 'barrel', 'crate', 'bones', 'bookshelf', 'sack', 'basket', 'urn', 'vase', 'box', 'corpse', 'fallen_'])) return { category: 'breakables', name };
  // Loose loot spots carry no item, only a spot kind ("ground", "weapon mystical treasure room").
  if (spawner.includes('loot_drop')) return { category: 'loot', name: `${prettyId(spawner) || 'Loose'} loot` };
  return { category: 'other', name: name || 'Spawn' };
}

export function toMarkers(rows: SpawnRow[], bossIds: Set<string>): Marker[] {
  const out: Marker[] = [];
  rows.forEach((r, i) => {
    const p = r.position;
    if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return;
    const c = classify(r, bossIds);
    out.push({
      key: `${i}`,
      category: c.category,
      name: c.name,
      note: c.note,
      x: p.x,
      y: p.y,
      z: typeof p.z === 'number' ? p.z : 0,
      variant: r.variant || '',
      spawnerId: r.spawn?.id || r.spawn_id || '',
      propsId: r.spawn?.props_id || undefined,
      monsterId: r.spawn?.monster_id || undefined,
    });
  });
  return out;
}

export type Bounds = { min_x: number; max_x: number; min_y: number; max_y: number };

// One tile is 3200 units wide, centred on the tile origin. Larger rooms grow
// toward -x and +y (matches the bounds DarkerDB reports for 2x2 and 2x1 rooms).
// sizeX/sizeY are the API's size_x/size_y. They are the room's width and height
// in tiles as drawn, which is the opposite of the world axes: Tower Bridge has
// size_x 1, size_y 2, a 512x1024 image, and world bounds that run two tiles
// along x (-4800..1600) and one along y. So world x spans sizeY tiles and
// world y spans sizeX tiles.
export function defaultBounds(sizeX = 1, sizeY = 1): Bounds {
  return { min_x: 1600 - 3200 * sizeY, max_x: 1600, min_y: -1600, max_y: -1600 + 3200 * sizeX };
}

// World -> percent of the minimap image. +x points up the image and +y points
// right (the engine's top-down view). Checked on the "Goblin Rooms" tile: its
// closed wall is the top of the image and its data has no connectors at +x.
export function toPercent(x: number, y: number, b: Bounds): { left: number; top: number } {
  const w = b.max_y - b.min_y || 1;
  const h = b.max_x - b.min_x || 1;
  return { left: ((y - b.min_y) / w) * 100, top: ((b.max_x - x) / h) * 100 };
}

export type LocationModule = {
  id: string;
  name: string;
  dungeon: string;
  bounds?: Bounds;
  points: { x: number; y: number; z: number; variant?: string }[];
};

// Container, shrine, monster and item-source responses all nest "modules with
// points" a little differently. Walk the JSON and collect every module entry.
export function extractLocations(json: unknown): LocationModule[] {
  const out = new Map<string, LocationModule>();
  const walk = (node: unknown, dungeon: string) => {
    if (Array.isArray(node)) { node.forEach(n => walk(n, dungeon)); return; }
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    const d = typeof o.dungeon === 'string' ? o.dungeon : typeof o.dungeon_type === 'string' ? (o.dungeon_type as string) : dungeon;
    const id = (typeof o.id === 'string' && o.id) || (typeof o.module_id === 'string' && o.module_id) || '';
    const pts = (o.points || o.spawn_points) as unknown;
    if (id.startsWith('id.module.') && Array.isArray(pts)) {
      const prev = out.get(id);
      const points = pts
        .filter((p: any) => p && typeof p.x === 'number' && typeof p.y === 'number')
        .map((p: any) => ({ x: p.x, y: p.y, z: typeof p.z === 'number' ? p.z : 0, variant: p.variant || p.layout || undefined }));
      const b = o.bounds as Bounds | undefined;
      if (prev) {
        prev.points.push(...points);
      } else {
        out.set(id, {
          id,
          name: typeof o.name === 'string' ? o.name : prettyId(id),
          dungeon: d,
          bounds: b && typeof b.min_x === 'number' ? b : undefined,
          points,
        });
      }
      return;
    }
    for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v, d);
  };
  walk(json, '');
  return [...out.values()];
}

export type MapRow = {
  id: string; name: string; display_name: string; type: string; game_type: string;
  chapter_name?: string; variant?: string;
};

const MODE_ORDER = ['n', 'h_r', 'a', 'a_h_r'];
export function modeOf(id: string): string {
  const m = id.match(/_(n|h_r|a|a_h_r)$/);
  return m ? m[1] : '';
}
export function modeLabel(row: MapRow): string {
  const m = row.display_name.match(/\(([^)]+)\)\s*$/);
  return m ? m[1] : 'Normal';
}

// Group dungeon map rows by family (crypts, goblin, ...), modes in a fixed order.
export function groupMaps(rows: MapRow[]): { key: string; label: string; modes: MapRow[] }[] {
  const groups = new Map<string, MapRow[]>();
  for (const r of rows) {
    if (r.game_type !== 'dungeon') continue;
    // DarkerDB also lists an older "ruins" copy of The Forgotten Castle with no floors;
    // a dungeon row with an empty floor list has nothing to show, so leave it out.
    const fl = (r as { floors?: unknown }).floors;
    if (Array.isArray(fl) && fl.length === 0) continue;
    if (!groups.has(r.type)) groups.set(r.type, []);
    groups.get(r.type)!.push(r);
  }
  const list = [...groups.entries()].map(([key, modes]) => {
    modes.sort((a, b) => MODE_ORDER.indexOf(modeOf(a.id)) - MODE_ORDER.indexOf(modeOf(b.id)));
    const base = modes.find(m => modeOf(m.id) === 'n') || modes[0];
    return { key, base, modes };
  });
  const nameCount = new Map<string, number>();
  list.forEach(g => nameCount.set(g.base.name, (nameCount.get(g.base.name) || 0) + 1));
  const first = list.map(g => ({
    key: g.key,
    label: (nameCount.get(g.base.name) || 0) > 1 && g.base.chapter_name ? `${g.base.name} - ${g.base.chapter_name}` : g.base.name,
    modes: g.modes,
  }));
  // Some families share both name and chapter (crypts and ruins), so add the family id.
  const labelCount = new Map<string, number>();
  first.forEach(g => labelCount.set(g.label, (labelCount.get(g.label) || 0) + 1));
  return first.map(g => ((labelCount.get(g.label) || 0) > 1 ? { ...g, label: `${g.label} (${prettyId(g.key)})` } : g));
}

// Plain-language layout rules from a floor's constraints.
export function describeConstraints(c: Record<string, number> | null | undefined): string[] {
  if (!c) return [];
  const range = (min?: number, max?: number) =>
    min != null && max != null ? (min === max ? `${min}` : `${min} to ${max}`) : min != null ? `at least ${min}` : max != null ? `up to ${max}` : '';
  const out: string[] = [];
  const add = (label: string, min?: number, max?: number) => { const r = range(min, max); if (r) out.push(`${label}: ${r}`); };
  add('Solo escapes', c.min_solo_escapes, c.max_solo_escapes);
  add('Group escapes', c.min_group_escapes, c.max_group_escapes);
  add('Escapes of any kind', c.min_any_escapes, c.max_any_escapes);
  add('Down portals', c.min_group_downs, c.max_group_downs);
  add('Altars', c.min_altars, c.max_altars);
  add('Keys', c.min_keys, c.max_keys);
  return out;
}

// ---------- spawn odds (pin details) ----------

// One dungeon tier as DarkerDB lists it on spawner candidates and loot rows.
export type Tier = { id?: string; code?: number; name?: string; mode?: string; floor?: number; family?: string; spawn_chance?: number };

// Map id suffix -> the mode name DarkerDB uses on tiers.
const MODE_NAMES: Record<string, string> = { n: 'normal', h_r: 'high_roller', a: 'adventure', a_h_r: 'adventure_high_roller' };
export const tierMode = (mapId: string) => MODE_NAMES[modeOf(mapId)] || '';

// The tier that matches the map being viewed: same mode, family and floor first,
// then same mode and floor in another family. Nothing if neither is listed.
export function pickTier(tiers: Tier[], mode: string, family: string, floor: number): Tier | undefined {
  const ok = tiers.filter(t => t && typeof t.code === 'number' && t.mode === mode && t.floor === floor);
  return ok.find(t => t.family === family) || ok[0];
}

// Percent text: 54.9%, 3.5%, 0.04%, 0.004%.
export function pct(p: number | undefined | null): string {
  if (typeof p !== 'number' || !isFinite(p)) return '?';
  const v = p * 100;
  if (v >= 10) return `${Math.round(v * 10) / 10}%`;
  if (v >= 1) return `${(Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '')}%`;
  if (v >= 0.01) return `${(Math.round(v * 100) / 100).toString()}%`;
  if (v <= 0) return '0%';
  return `${Number(v.toPrecision(1))}%`;
}
