'use client';

// Details for one map symbol: what that spot can spawn (with odds for the map
// being viewed) and what the chosen spawn drops. All data from DarkerDB.

import { useEffect, useMemo, useState } from 'react';
import { CATEGORIES, Category, Marker, Tier, pickTier, prettyId, pct } from '../lib/mapData';
import { CatIcon } from './icons';

type Candidate = {
  monster_id?: string | null; props_id?: string | null; loot_drop_group_id?: string | null;
  spawn_rate?: number; spawn_chance?: number; map_tiers?: Tier[];
};
type Drop = { item_id?: string; name?: string; rarity?: string; drop_rate?: number; map_tier?: Tier };
type Row = { key: string; name: string; chance?: number; monster?: string; props?: string; empty: boolean };

// Responses are large (a chest's drop list is a few hundred KB), so keep each one
// for the visit. A failed request is forgotten so it can be tried again.
const cache = new Map<string, Promise<any>>();
function getBody(path: string): Promise<any> {
  let p = cache.get(path);
  if (!p) {
    p = fetch(`/api/ddb/${path}`)
      .then(r => { if (!r.ok) throw new Error(r.status === 404 ? 'not found' : `DarkerDB returned ${r.status}`); return r.json(); })
      .then(j => (j && typeof j === 'object' && 'body' in j ? j.body : j));
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p;
}

// Categories whose things can have a drop list worth fetching.
const HAS_DROPS: Category[] = ['chests', 'special', 'monsters', 'bosses', 'loot', 'ores', 'herbs', 'breakables'];

function gradeLabel(id: string): string {
  if (/_elite$/.test(id)) return ' (Elite)';
  if (/_nightmare$/.test(id)) return ' (Nightmare)';
  return '';
}
function candName(c: Candidate): string {
  if (c.monster_id) return prettyId(c.monster_id) + gradeLabel(c.monster_id);
  if (c.props_id) return prettyId(c.props_id);
  return 'Nothing spawns';
}

const RARITY: Record<string, string> = {
  poor: '#9ca3af', common: '#e5e7eb', uncommon: '#4ade80', rare: '#60a5fa',
  epic: '#c084fc', legendary: '#fb923c', unique: '#facc15', artifact: '#f87171',
};

export function PinDetails({ marker, mode, family, floor, actions, onClose, onShowInList }: {
  marker: Marker; mode: string; family: string; floor: number;
  actions?: React.ReactNode; onClose?: () => void; onShowInList?: () => void;
}) {
  const cat = CATEGORIES.find(c => c.key === marker.category);
  const [spawner, setSpawner] = useState<{ candidates?: Candidate[] } | null>(null);
  const [spErr, setSpErr] = useState<string | null>(null);
  const [pick, setPick] = useState<string>('');
  const [drops, setDrops] = useState<{ list: Drop[]; tier?: string } | null>(null);
  const [dropErr, setDropErr] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let off = false;
    setSpawner(null); setSpErr(null); setPick('');
    if (!marker.spawnerId) { setSpErr('not found'); return; }
    getBody(`v2/spawners/${encodeURIComponent(marker.spawnerId)}?locale=en`)
      .then(b => { if (!off) setSpawner(b || {}); })
      .catch(e => { if (!off) setSpErr(e.message || 'Could not load spawn odds.'); });
    return () => { off = true; };
  }, [marker.spawnerId]);

  // The tier for this map, and each candidate's chance at it.
  const { rows, tier, everywhere } = useMemo(() => {
    const cands = (spawner?.candidates || []) as Candidate[];
    const allTiers = cands.flatMap(c => c.map_tiers || []);
    const t = pickTier(allTiers, mode, family, floor);
    const out: Row[] = [];
    let anyEverywhere = false;
    cands.forEach((c, i) => {
      let chance: number | undefined;
      if (!c.map_tiers || c.map_tiers.length === 0) { chance = c.spawn_chance; anyEverywhere = true; }
      else if (t) { const m = c.map_tiers.find(x => x.code === t.code); if (!m) return; chance = m.spawn_chance; }
      else return;
      out.push({ key: `${i}`, name: candName(c), chance, monster: c.monster_id || undefined, props: c.props_id || undefined, empty: !c.monster_id && !c.props_id });
    });
    out.sort((a, b) => (b.chance || 0) - (a.chance || 0));
    return { rows: out, tier: t, everywhere: anyEverywhere && !t };
  }, [spawner, mode, family, floor]);

  // Start on the spawn this symbol was drawn for.
  useEffect(() => {
    if (!rows.length) return;
    const chest = marker.category === 'chests' || marker.category === 'special';
    const own = (chest && rows.find(r => r.props && r.props === marker.propsId))
      || rows.find(r => r.monster && r.monster === marker.monsterId)
      || rows.find(r => r.props && r.props === marker.propsId)
      || rows.find(r => !r.empty);
    setPick(p => p || own?.key || '');
  }, [rows, marker]);

  const chosen = rows.find(r => r.key === pick);
  const wantDrops = HAS_DROPS.includes(marker.category) || !!chosen?.monster;

  useEffect(() => {
    let off = false;
    setDrops(null); setDropErr(null); setShowAll(false);
    if (!chosen || chosen.empty || !wantDrops) return;
    const grade = tier?.code;
    const load = async () => {
      if (chosen.monster) {
        const path = `v2/monsters/${encodeURIComponent(chosen.monster)}/loot?locale=en${grade ? `&dungeon_grade=${grade}` : ''}`;
        const b = await getBody(path);
        const list = (Array.isArray(b) ? b : b?.drops || []) as Drop[];
        return { list, tier: tier?.name || list[0]?.map_tier?.name };
      }
      // Chests: read the container, then ask again for this map's tier if it has one.
      const base = `v2/containers/${encodeURIComponent(chosen.props!)}?locale=en`;
      let b = await getBody(grade ? `${base}&dungeon_grade=${grade}` : base);
      let name = tier?.name;
      if (!grade) {
        const t = pickTier((b?.available_map_tiers || []) as Tier[], mode, family, floor);
        if (t && t.code !== (typeof b?.dungeon_grade === 'object' ? b.dungeon_grade?.code : b?.dungeon_grade)) {
          b = await getBody(`${base}&dungeon_grade=${t.code}`);
        }
        name = t?.name;
      }
      return { list: (b?.drops || []) as Drop[], tier: name };
    };
    load()
      .then(d => { if (!off) setDrops(d); })
      .catch(e => { if (!off) setDropErr(e.message || 'Could not load drops.'); });
    return () => { off = true; };
  }, [chosen?.key, chosen?.monster, chosen?.props, chosen?.empty, wantDrops, tier, mode, family, floor]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = drops?.list || [];
  const shownDrops = showAll ? list : list.slice(0, 12);

  return (
    <div className="text-sm" data-testid="pin-details">
      <div className="flex items-start gap-2">
        <CatIcon cat={marker.category} size={22} />
        <div className="min-w-0 flex-1">
          <div className="text-[#f3ecd0] font-semibold break-words">{marker.name}</div>
          <div className="text-white/55 text-xs">{cat?.label}{marker.note ? ` · ${marker.note}` : ''}</div>
        </div>
        {onClose && (
          <button onClick={onClose} aria-label="Close details" className="shrink-0 w-8 h-8 rounded-lg border border-white/15 text-[#f3ecd0] hover:bg-white/10">✕</button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {onShowInList && (
          <button onClick={onShowInList} className="px-2.5 py-1.5 rounded-lg border border-white/15 text-xs text-[#f3ecd0] hover:bg-white/10">Show in list</button>
        )}
        {actions}
      </div>

      <h3 className="mt-3 text-xs uppercase tracking-wide text-[#e6c65a]">What can spawn here</h3>
      {spErr ? (
        <p className="text-white/50 text-xs mt-1">{spErr === 'not found' ? 'No spawn odds listed for this spot.' : spErr}</p>
      ) : !spawner ? (
        <p className="text-white/50 text-xs mt-1">Loading odds…</p>
      ) : rows.length === 0 ? (
        <p className="text-white/50 text-xs mt-1">No spawn odds listed for this map mode and floor.</p>
      ) : (
        <>
          <p className="text-white/45 text-[11px] mt-0.5">{tier?.name ? `Odds for ${tier.name}.` : everywhere ? 'Same odds on every map.' : ''} Tap one to see its drops.</p>
          <ul className="mt-1 divide-y divide-white/5">
            {rows.map(r => (
              <li key={r.key}>
                <button
                  onClick={() => !r.empty && setPick(r.key)}
                  disabled={r.empty}
                  className={`w-full flex items-center gap-2 px-1.5 py-1 rounded text-left ${r.key === pick ? 'bg-[#e6c65a]/15' : r.empty ? '' : 'hover:bg-white/5'}`}
                >
                  <span className={`flex-1 min-w-0 break-words ${r.empty ? 'text-white/45' : 'text-[#f3ecd0]'}`}>{r.name}</span>
                  <span className="shrink-0 tabular-nums text-[#e6c65a]">{pct(r.chance)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {chosen && !chosen.empty && wantDrops && (
        <>
          <h3 className="mt-3 text-xs uppercase tracking-wide text-[#e6c65a]">Drops from {chosen.name}</h3>
          {dropErr ? (
            <p className="text-white/50 text-xs mt-1">{dropErr === 'not found' ? 'No drop list for this.' : dropErr}</p>
          ) : !drops ? (
            <p className="text-white/50 text-xs mt-1">Loading drops…</p>
          ) : list.length === 0 ? (
            <p className="text-white/50 text-xs mt-1">No drops listed.</p>
          ) : (
            <>
              <p className="text-white/45 text-[11px] mt-0.5">Chance of at least one, with no luck{drops.tier ? `, ${drops.tier}` : ''}.</p>
              <ul className="mt-1 divide-y divide-white/5">
                {shownDrops.map((d, i) => (
                  <li key={`${d.item_id || d.name}-${i}`} className="flex items-center gap-2 px-1.5 py-1">
                    <span className="flex-1 min-w-0 break-words" style={{ color: RARITY[(d.rarity || '').toLowerCase()] || '#f3ecd0' }}>
                      {d.name || prettyId(d.item_id)}
                    </span>
                    {d.rarity && <span className="shrink-0 text-[11px] text-white/45 capitalize">{d.rarity}</span>}
                    <span className="shrink-0 w-14 text-right tabular-nums text-[#f3ecd0]">{pct(d.drop_rate)}</span>
                  </li>
                ))}
              </ul>
              {list.length > 12 && (
                <button onClick={() => setShowAll(s => !s)} className="mt-1 text-xs text-[#e6c65a] hover:underline">
                  {showAll ? 'Show fewer' : `Show all ${list.length}`}
                </button>
              )}
            </>
          )}
        </>
      )}
      <p className="text-white/35 text-[10px] mt-2">Odds and drops from DarkerDB.</p>
    </div>
  );
}
