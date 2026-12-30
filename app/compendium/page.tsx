'use client';

import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Header from '../components/Header';
import { useEscape } from '../lib/useEscape';
import LoadError from '../components/LoadError';
import { groupMaps, modeOf, prettyId, type MapRow } from '../lib/mapData';
import { CRAFTING_ENABLED } from '../lib/features';

/* eslint-disable @typescript-eslint/no-explicit-any */

async function ddb(path: string): Promise<any> {
  const r = await fetch(`/api/ddb/${path}`);
  if (!r.ok) throw new Error(`DarkerDB returned ${r.status}`);
  return r.json();
}
const bodyOf = (j: any) => (j && typeof j === 'object' && 'body' in j ? j.body : j);
const rowsOf = (j: any): any[] => {
  const b = bodyOf(j);
  if (Array.isArray(b)) return b;
  if (b && Array.isArray(b.results)) return b.results;
  if (b && Array.isArray(b.rows)) return b.rows;
  return [];
};
async function ddbAll(path: string): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 12; i++) {
    const sep = path.includes('?') ? '&' : '?';
    const j = await ddb(cursor ? `${path}${sep}cursor=${encodeURIComponent(cursor)}` : path);
    out.push(...rowsOf(j));
    cursor = j?.pagination?.next || null;
    if (!cursor) break;
  }
  return out;
}

const GRADE_ORDER = ['common', 'elite', 'nightmare'];
const GRADE_LABEL: Record<string, string> = { common: 'Common', elite: 'Elite', nightmare: 'Nightmare' };
const CLASS_LABEL: Record<string, string> = { boss: 'Boss', sub_boss: 'Sub-boss', normal: 'Monster' };
const CLASS_COLOR: Record<string, string> = { boss: '#f43f5e', sub_boss: '#fb923c', normal: '#f87171' };
const RARITY_COLOR: Record<string, string> = {
  poor: '#6b7280', common: '#d1d5db', uncommon: '#86efac', rare: '#7dd3fc',
  epic: '#c4b5fd', legendary: '#fdba74', unique: '#fde047', artifact: '#f87171',
};
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

// "Gold Coin ×40, Iron Ore ×3" from a costs/materials list.
const costText = (list: any[]) =>
  (list || []).map(c => `${c.name || prettyId(c.item_id || '')}${c.amount > 1 ? ` ×${c.amount}` : ''}`).join(', ') || '—';

// Deep link into the map page filtered to one entity's pins.
const mapLink = (mapId: string, roomId: string, focusName?: string, focusCat?: string) =>
  `/map?map=${encodeURIComponent(mapId)}&room=${encodeURIComponent(roomId)}` +
  (focusName ? `&focus=${encodeURIComponent(focusName)}` : '') +
  (focusCat ? `&focuscat=${encodeURIComponent(focusCat)}` : '');

const locChip =
  'px-2 py-1 rounded bg-white/5 border border-white/10 text-[11px] text-white/60 hover:border-[#e6c65a]/50 hover:text-[#f3ecd0] transition-colors';

function ensureModelViewer() {
  if (typeof document === 'undefined' || document.getElementById('model-viewer-script')) return;
  const sc = document.createElement('script');
  sc.id = 'model-viewer-script';
  sc.type = 'module';
  sc.src = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js';
  document.head.appendChild(sc);
}

const inputCls = 'px-3 py-2 bg-[#0a1610] border border-[#e8c35a]/40 rounded-lg text-sm text-[#f3ead2] placeholder-white/30 focus:outline-none focus:border-[#e8c35a]';
const chip = (active: boolean, color = '#e8c35a') =>
  `px-3 py-1 rounded-full text-xs font-bold border transition-colors ${active ? 'text-[#14110a]' : 'text-white/70 hover:text-white'} ${active ? '' : 'bg-white/5 border-white/15 hover:border-white/30'}`;
const chipStyle = (active: boolean, color: string): React.CSSProperties =>
  active ? { background: color, borderColor: color } : {};

// ---------- shared bits ----------

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between text-sm border-b border-white/5 py-1">
      <span className="text-white/55">{label}</span>
      <span className="font-semibold tabular-nums text-white/90">{value}</span>
    </div>
  );
}

function ItemLink({ id, name, icon }: { id?: string; name: string; icon?: string }) {
  const href = id ? `/item-check?item=${encodeURIComponent(id)}` : '#';
  return (
    <a href={href} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-white/5 min-w-0" title={name}>
      {icon ? <img src={icon} alt="" loading="lazy" className="w-6 h-6 object-contain shrink-0" /> : <span className="w-6 h-6 shrink-0" />}
      <span className="text-xs text-[#f3ecd0] truncate">{name}</span>
    </a>
  );
}

// ---------- shared dungeon-map lookup ----------

// Spawn data names a dungeon type ("crypt", "goblin_cave"); map families use
// their own keys ("crypts", "goblin"). Fuzzy-match, preferring the normal mode.
function useDungeonMaps() {
  const [fams, setFams] = useState<{ key: string; label: string; modes: MapRow[] }[]>([]);
  useEffect(() => {
    ddbAll('v2/maps?limit=200&locale=en')
      .then(r => setFams(groupMaps(r as MapRow[])))
      .catch(() => { /* spawn links just won't resolve */ });
  }, []);
  const mapForDungeon = (dungeon: string): MapRow | undefined => {
    const d = (dungeon || '').toLowerCase();
    const f = fams.find(x => x.key === d)
      || fams.find(x => x.key.startsWith(d) || d.startsWith(x.key))
      || fams.find(x => x.key.split('_')[0] === d.split('_')[0]);
    const modes = f?.modes || [];
    return modes.find(m => modeOf(m.id) === 'n') || modes[0];
  };
  return { fams, mapForDungeon };
}

// ---------- Monsters tab ----------

type MonsterGroup = {
  archetype: string;
  name: string;
  classType: string;
  iconUrl?: string;
  modelUrl?: string;
  grades: any[]; // variants, sorted by grade rank
};

function groupMonsters(rows: any[]): MonsterGroup[] {
  const map = new Map<string, MonsterGroup>();
  for (const m of rows) {
    const key = m.archetype || m.id;
    let g = map.get(key);
    if (!g) {
      g = { archetype: key, name: m.name, classType: m.class_type || 'normal', iconUrl: m.icon_url, modelUrl: m.model_url, grades: [] };
      map.set(key, g);
    }
    g.grades.push(m);
  }
  for (const g of map.values()) {
    g.grades.sort((a, b) => GRADE_ORDER.indexOf(a.grade_type) - GRADE_ORDER.indexOf(b.grade_type));
    const best = [...g.grades].reverse().find(v => v.model_url) || g.grades[g.grades.length - 1];
    g.iconUrl = best.icon_url || g.iconUrl;
    g.modelUrl = best.model_url || g.modelUrl;
  }
  return [...map.values()];
}

function MonsterCard({ g, onOpen }: { g: MonsterGroup; onOpen: () => void }) {
  const top = g.grades[g.grades.length - 1];
  const color = CLASS_COLOR[g.classType] || '#f87171';
  return (
    <button onClick={onOpen} className="bb-panel bb-card p-3 flex flex-col gap-2 text-left w-full hover:border-[#e6c65a]/50 transition-colors">
      <div className="flex items-center gap-3">
        {g.iconUrl
          ? <img src={g.iconUrl} alt="" loading="lazy" className="w-11 h-11 object-contain shrink-0" />
          : <span className="w-11 h-11 rounded bg-white/5 shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className="text-[#f3ecd0] font-bold text-sm truncate">{g.name}</p>
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color }}>{CLASS_LABEL[g.classType] || g.classType}</p>
        </div>
        {g.grades.length > 1 && (
          <span className="text-[10px] text-white/40">{g.grades.map(v => GRADE_LABEL[v.grade_type]?.[0]).join('·')}</span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-1 text-center">
        <div><p className="text-[#e6c65a] font-bold text-sm tabular-nums">{top?.max_health?.toLocaleString() ?? '—'}</p><p className="text-[10px] text-white/40">HP</p></div>
        <div><p className="text-[#e6c65a] font-bold text-sm tabular-nums">{top?.physical_damage ?? '—'}</p><p className="text-[10px] text-white/40">Dmg</p></div>
        <div><p className="text-[#e6c65a] font-bold text-sm tabular-nums">{top?.adventure_points ?? '—'}</p><p className="text-[10px] text-white/40">AP</p></div>
      </div>
    </button>
  );
}

function MonsterDetail({ group, onClose }: { group: MonsterGroup; onClose: () => void }) {
  useEscape(true, onClose);
  const [variantId, setVariantId] = useState(group.grades[group.grades.length - 1].id);
  const [detail, setDetail] = useState<any>(null);
  const [loot, setLoot] = useState<any[] | null>(null);
  const [locRaw, setLocRaw] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let dead = false;
    setDetail(null); setLoot(null); setLocRaw(null); setErr('');
    (async () => {
      try {
        const [d, l, lo] = await Promise.all([
          ddb(`v2/monsters/${encodeURIComponent(variantId)}?locale=en`),
          ddb(`v2/monsters/${encodeURIComponent(variantId)}/loot?locale=en`).catch(() => null),
          ddb(`v2/monsters/${encodeURIComponent(variantId)}/locations?locale=en`).catch(() => null),
        ]);
        if (dead) return;
        setDetail(bodyOf(d));
        setLoot(rowsOf(l));
        setLocRaw(bodyOf(lo));
      } catch (e: any) { if (!dead) setErr(e.message); }
    })();
    return () => { dead = true; };
  }, [variantId]);

  const m = detail || group.grades.find(v => v.id === variantId) || group.grades[group.grades.length - 1];
  const abilities: any[] = m?.abilities || [];
  const dr = m?.damage_reductions || {};
  const drRows = Object.entries(dr).filter(([, v]) => typeof v === 'number' && v !== 0);
  // Marker names on the map are prettyId(monster spawn id) — all grade variants
  // collapse to the same base name, which is what `focus` matches.
  const focusName = prettyId(variantId) || group.name;
  const dungeons: any[] = locRaw?.dungeons || [];

  return (
    <div className="fixed inset-0 z-[9998] bg-black/75 flex items-start justify-center p-3 sm:p-6 overflow-y-auto" onClick={onClose}>
      <div className="bb-panel rounded-xl w-full max-w-4xl my-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 p-4 pb-0">
          <div className="flex items-center gap-3 min-w-0">
            {m?.icon_url && <img src={m.icon_url} alt="" className="w-12 h-12 object-contain" />}
            <div className="min-w-0">
              <h3 className="text-[#f3ecd0] font-bold text-xl truncate" style={{ fontFamily: 'Cinzel, serif' }}>{m?.name || group.name}</h3>
              <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: CLASS_COLOR[m?.class_type] || '#f87171' }}>
                {CLASS_LABEL[m?.class_type] || m?.class_type}{m?.grade_type ? ` · ${GRADE_LABEL[m.grade_type] || m.grade_type}` : ''}
                {m?.character_types?.length ? ` · ${m.character_types.join(', ')}` : ''}
              </p>
              <a href={`/sim?mob=${encodeURIComponent(variantId)}`} className="inline-block mt-1 px-2.5 py-1 rounded border border-[#8f9cf5]/40 bg-[#8f9cf5]/10 text-[#b9c2ff] text-[11px] font-bold hover:bg-[#8f9cf5]/20 transition-colors">
                Simulate fight →
              </a>
            </div>
          </div>
          <button onClick={onClose} className="text-white/50 hover:text-white text-2xl leading-none" aria-label="Close">×</button>
        </div>

        {group.grades.length > 1 && (
          <div className="flex gap-1.5 px-4 pt-3 flex-wrap">
            {group.grades.map(v => (
              <button key={v.id} onClick={() => setVariantId(v.id)}
                className={`px-3 py-1 rounded-full text-xs font-bold border ${v.id === variantId ? 'bg-[#e8c35a] text-[#14110a] border-[#e8c35a]' : 'bg-white/5 border-white/15 text-white/70'}`}>
                {GRADE_LABEL[v.grade_type] || v.grade_type}
              </button>
            ))}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-4 p-4">
          {/* left: model + vitals */}
          <div className="flex flex-col gap-3">
            <div className="rounded-lg border border-[#e6c65a]/15 bg-gradient-to-b from-[#0c1710] to-[#07110c] overflow-hidden" style={{ minHeight: 280 }}>
              {m?.model_url ? (
                createElement('model-viewer', {
                  key: m.model_url,
                  src: m.model_url,
                  'camera-controls': '',
                  'auto-rotate': '',
                  'shadow-intensity': '1',
                  'interaction-prompt': 'none',
                  style: { width: '100%', height: 280, background: 'transparent' } as React.CSSProperties,
                })
              ) : (
                <div className="h-[280px] flex items-center justify-center text-white/30 text-sm">No model</div>
              )}
            </div>
            {err && <p className="text-red-300 text-sm">{err}</p>}
            <div className="bb-panel p-3">
              <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-1">Vitals</p>
              <Stat label="Health" value={m?.max_health?.toLocaleString() ?? '—'} />
              <Stat label="Move speed" value={m?.move_speed ?? '—'} />
              <Stat label="Physical damage" value={m?.physical_damage ?? '—'} />
              <Stat label="Magic resistance" value={m?.magic_resistance ?? '—'} />
              <Stat label="Impact resist / endurance" value={`${m?.impact_resistance ?? '—'} / ${m?.max_impact_endurance ?? '—'}`} />
              <Stat label="Adventure points" value={m?.adventure_points ?? '—'} />
              <Stat label="Experience" value={m?.experience ?? '—'} />
              {m?.attributes && (
                <>
                  <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mt-3 mb-1">Attributes</p>
                  {Object.entries(m.attributes).map(([k, v]) => <Stat key={k} label={k[0].toUpperCase() + k.slice(1)} value={String(v)} />)}
                </>
              )}
              {drRows.length > 0 && (
                <>
                  <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mt-3 mb-1">Resistances</p>
                  {drRows.map(([k, v]) => <Stat key={k} label={k.replace(/_/g, ' ')} value={String(v)} />)}
                </>
              )}
            </div>
          </div>

          {/* right: abilities, loot, locations */}
          <div className="flex flex-col gap-3 min-w-0">
            <div className="bb-panel p-3">
              <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-1">Attacks & abilities</p>
              {!detail && !err && <p className="text-white/40 text-sm">Loading…</p>}
              {abilities.length === 0 && detail && <p className="text-white/40 text-sm">No ability data.</p>}
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {abilities.map((a, i) => (
                  <div key={a.id || i} className="border-b border-white/5 pb-2 last:border-0">
                    <p className="text-sm font-semibold text-[#f3ecd0]">{a.name || a.id}</p>
                    {a.description && <p className="text-xs text-white/55 leading-snug">{a.description}</p>}
                    {(a.hits || []).map((h: any, j: number) => (
                      <p key={j} className="text-[11px] text-white/45 mt-0.5">
                        {(h.damage_ratio ? `${Math.round(h.damage_ratio * 100)}% ` : '')}
                        {(h.damage_types || []).join('/')}{h.impact_power ? ` · impact ${h.impact_power}` : ''}
                      </p>
                    ))}
                    {(a.statuses || []).map((s: any, j: number) => (
                      <p key={j} className="text-[11px] text-[#f0a35a] mt-0.5">
                        {s.name}{s.duration_ms ? ` (${Math.round(s.duration_ms / 1000)}s)` : ''}{s.move_speed_mod ? ` · ${s.move_speed_mod > 0 ? '+' : ''}${Math.round(s.move_speed_mod / 10)}% speed` : ''}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="bb-panel p-3">
              <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-1">Loot table {loot ? `(${loot.length})` : ''}</p>
              {!loot && !err && <p className="text-white/40 text-sm">Loading…</p>}
              {loot?.length === 0 && <p className="text-white/40 text-sm">No loot data.</p>}
              <div className="grid sm:grid-cols-2 gap-x-2 max-h-56 overflow-y-auto pr-1">
                {loot?.map((l) => (
                  <div key={l.item_id || l.name} className="flex items-center justify-between gap-2 px-2 py-1 rounded hover:bg-white/5">
                    <ItemLink id={l.archetype || l.item_id} name={l.name} icon={l.icon_url} />
                    <span className="text-xs font-bold tabular-nums shrink-0" style={{ color: RARITY_COLOR[l.rarity] || '#d1d5db' }}>
                      {pct(l.rarity_drop_rate ?? l.drop_rate ?? 0)}{(l.counts?.length > 1 || (l.count && l.count > 1)) ? ` ×${l.count ?? l.counts?.[0]}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bb-panel p-3">
              <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-1">Where it spawns</p>
              {!locRaw && !err && <p className="text-white/40 text-sm">Loading…</p>}
              {locRaw && dungeons.length === 0 && <p className="text-white/40 text-sm">No known spawn locations.</p>}
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {dungeons.map((d, i) => {
                  // Prefer the normal-mode map for links; other modes spawn the same rooms.
                  const maps: any[] = d.maps || [];
                  const map = maps.find((x: any) => x.mode === 'normal') || maps[0];
                  const mods: any[] = d.modules || [];
                  return (
                    <div key={d.dungeon || i}>
                      <p className="text-xs font-semibold text-white/70 mb-1">
                        {map?.name || prettyId(d.dungeon)}
                        {map && maps.length > 1 ? <span className="text-white/35 font-normal"> · {maps.length} modes</span> : null}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {mods.map((mod: any) => (
                          <a key={mod.id} href={map ? mapLink(map.id, mod.id, focusName) : '#'} className={locChip} title="Open this room on the map, filtered to this monster">
                            {mod.name || prettyId(mod.id)}{mod.spawn_count > 1 ? ` ×${mod.spawn_count}` : ''}
                          </a>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MonstersTab() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [open, setOpen] = useState<MonsterGroup | null>(null);
  // Map-family filter: lazily builds archetype -> dungeon families from each
  // monster's locations endpoint the first time a family is picked.
  const [families, setFamilies] = useState<{ key: string; label: string }[]>([]);
  const [mapSel, setMapSel] = useState('');
  const [indexTick, setIndexTick] = useState(0);
  const [indexing, setIndexing] = useState<{ done: number; total: number } | null>(null);
  const locIndex = useRef(new Map<string, Set<string>>());
  const famOf = useRef(new Map<string, string>());
  const openParam = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') openParam.current = new URLSearchParams(window.location.search).get('open');
    let dead = false;
    ddbAll('v2/monsters?limit=50&locale=en')
      .then(r => { if (!dead) setRows(r); })
      .catch(e => { if (!dead) setErr(e.message); });
    ddbAll('v2/maps?limit=200&locale=en')
      .then(mrows => {
        if (dead) return;
        const gs = groupMaps(mrows as MapRow[]);
        setFamilies(gs.map(g => ({ key: g.key, label: g.label })));
        gs.forEach(g => g.modes.forEach(mo => famOf.current.set(mo.id, g.key)));
      })
      .catch(() => { /* map filter just won't offer families */ });
    return () => { dead = true; };
  }, []);

  const baseGroups = useMemo(() => {
    if (!rows) return [];
    let g = groupMonsters(rows);
    if (cls) g = g.filter(x => x.classType === cls);
    const term = q.trim().toLowerCase();
    if (term) g = g.filter(x => x.name.toLowerCase().includes(term) || (x.grades.some(v => (v.character_types || []).join(' ').toLowerCase().includes(term))));
    const rank = { boss: 0, sub_boss: 1, normal: 2 };
    return g.sort((a, b) => (rank[a.classType as keyof typeof rank] ?? 3) - (rank[b.classType as keyof typeof rank] ?? 3) || a.name.localeCompare(b.name));
  }, [rows, q, cls]);

  // Deep link: /compendium?open=<monster variant or archetype id>
  useEffect(() => {
    if (!openParam.current || open || !baseGroups.length) return;
    const want = openParam.current;
    const g = baseGroups.find(x => x.archetype === want || x.grades.some(v => v.id === want));
    if (g) { setOpen(g); ensureModelViewer(); openParam.current = null; }
  }, [baseGroups, open]);

  // Kick off location indexing for the visible groups when a family is picked.
  useEffect(() => {
    if (!mapSel || !baseGroups.length) return;
    const missing = baseGroups.filter(g => !locIndex.current.has(g.archetype));
    if (!missing.length) return;
    let dead = false;
    setIndexing({ done: 0, total: missing.length });
    const queue = [...missing];
    const worker = async () => {
      while (!dead && queue.length) {
        const g = queue.shift()!;
        const set = new Set<string>();
        try {
          const j = await ddb(`v2/monsters/${encodeURIComponent(g.grades[0].id)}/locations?locale=en`);
          const b = bodyOf(j);
          (b?.dungeons || []).forEach((d: any) => (d.maps || []).forEach((mp: any) => {
            const f = famOf.current.get(mp.id);
            if (f) set.add(f);
          }));
        } catch { /* leave empty */ }
        locIndex.current.set(g.archetype, set);
        if (!dead) setIndexing({ done: missing.length - queue.length, total: missing.length });
      }
    };
    Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]).then(() => {
      if (!dead) { setIndexing(null); setIndexTick(t => t + 1); }
    });
    return () => { dead = true; };
  }, [mapSel, baseGroups]);

  const groups = useMemo(() => {
    if (!mapSel) return baseGroups;
    return baseGroups.filter(g => locIndex.current.get(g.archetype)?.has(mapSel));
    // indexTick re-renders as the lazy index fills in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseGroups, mapSel, indexTick]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search monsters…" className={`${inputCls} w-56`} />
        {[['', 'All'], ['boss', 'Bosses'], ['sub_boss', 'Sub-bosses'], ['normal', 'Monsters']].map(([v, l]) => (
          <button key={v} onClick={() => setCls(v)} className={chip(cls === v)} style={chipStyle(cls === v, '#e8c35a')}>{l}</button>
        ))}
        {families.length > 0 && (
          <select value={mapSel} onChange={e => setMapSel(e.target.value)} className={`${inputCls} ml-auto`} title="Only monsters that spawn in this dungeon">
            <option value="">All dungeons</option>
            {families.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        )}
        <span className="text-white/40 text-xs">{groups.length} monsters{indexing ? ` · indexing spawns ${indexing.done}/${indexing.total}…` : ''}</span>
      </div>
      {rows === null && !err && <p className="text-white/50 text-center py-10">Summoning the bestiary…</p>}
      {err && <LoadError compact message="The bestiary didn't answer." onRetry={() => window.location.reload()} />}
      {rows && groups.length === 0 && <p className="text-white/40 italic text-center py-10">{mapSel && indexing ? 'Indexing spawn tables…' : 'No monsters match.'}</p>}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {groups.map(g => <MonsterCard key={g.archetype} g={g} onOpen={() => { setOpen(g); ensureModelViewer(); }} />)}
      </div>
      {open && <MonsterDetail group={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

// ---------- Loot tab ----------

function LootTab() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [item, setItem] = useState<any | null>(null);
  const [sources, setSources] = useState<any | null>(null);
  const [err, setErr] = useState('');
  const [attempts, setAttempts] = useState(25);
  const [party, setParty] = useState(1);
  const [mode, setMode] = useState('best');
  const [fams, setFams] = useState<{ key: string; label: string; modes: MapRow[] }[]>([]);
  const [contDetail, setContDetail] = useState<{ id: string; name: string; locs: any[] } | null>(null);
  const [contLoading, setContLoading] = useState('');
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    ddbAll('v2/maps?limit=200&locale=en')
      .then(r => setFams(groupMaps(r as MapRow[])))
      .catch(() => { /* spawn links just won't resolve */ });
  }, []);

  // Spawn data names a dungeon type ("crypt", "goblin_cave"); map families use
  // their own keys ("crypts", "goblin"). Fuzzy-match, preferring the normal mode.
  const mapForDungeon = (dungeon: string): MapRow | undefined => {
    const d = (dungeon || '').toLowerCase();
    const f = fams.find(x => x.key === d)
      || fams.find(x => x.key.startsWith(d) || d.startsWith(x.key))
      || fams.find(x => x.key.split('_')[0] === d.split('_')[0]);
    const modes = f?.modes || [];
    return modes.find(m => modeOf(m.id) === 'n') || modes[0];
  };

  const openContainer = async (c: any) => {
    const id = c.container_id || c.id;
    if (!id) return;
    if (contDetail?.id === id) { setContDetail(null); return; }
    setContLoading(id); setContDetail(null);
    try {
      const j = await ddb(`v2/containers/${encodeURIComponent(id)}?locale=en`);
      const b = bodyOf(j) || {};
      setContDetail({ id, name: b.name || c.name || 'Container', locs: b.locations || [] });
    } catch { setContDetail({ id, name: c.name || 'Container', locs: [] }); }
    setContLoading('');
  };

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults(null); return; }
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(async () => {
      setSearching(true);
      try {
        const j = await ddb(`v2/search?q=${encodeURIComponent(term)}&limit=8&locale=en`);
        setResults(rowsOf(j).filter(r => r.type === 'item'));
      } catch { setResults([]); }
      setSearching(false);
    }, 350);
    return () => { if (debounce.current) clearTimeout(debounce.current); };
  }, [q]);

  const pick = async (r: any) => {
    setQ(''); setResults(null); setItem(r); setSources(null); setErr('');
    try {
      const vid = r.icon_id && String(r.icon_id).startsWith('id.item.') ? r.icon_id : r.id;
      let j: any;
      try { j = await ddb(`v2/items/${encodeURIComponent(vid)}/sources?locale=en`); }
      catch { j = await ddb(`v2/items/${encodeURIComponent(r.id)}/sources?locale=en`); }
      setSources(bodyOf(j) || {});
    } catch (e: any) { setErr(e.message); }
  };

  // Rate for a drop under a gamemode tier; 'best' takes the highest active tier.
  const rateFor = (d: any, m: string) => {
    const tiers = (d.tiers || []).filter((t: any) => t.active);
    if (m === 'best') return Math.max(d.drop_rate ?? 0, d.conditional_drop_rate ?? 0, ...tiers.map((t: any) => t.rate ?? 0));
    const t = tiers.find((t: any) => t.code === m);
    return t?.rate ?? d.drop_rate ?? d.conditional_drop_rate ?? 0;
  };

  // Best available rate for the calculator across every monster that drops it.
  const calc = useMemo(() => {
    if (!sources?.drops?.length) return null;
    let best: any = null, bp = 0;
    for (const d of sources.drops) {
      const p = rateFor(d, mode);
      if (p > bp) { bp = p; best = d; }
    }
    if (!bp) return null;
    const rolls = Math.max(1, attempts) * Math.max(1, party);
    return { p: bp, chance: 1 - Math.pow(1 - bp, rolls), expected: rolls * bp, monster: best.name, luck: best.luck_applies };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, attempts, party, mode]);

  const drops: any[] = useMemo(() =>
    [...(sources?.drops || [])].sort((a, b) => rateFor(b, 'best') - rateFor(a, 'best')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sources]);
  const containers: any[] = sources?.containers || [];
  const spawns: any[] = sources?.world_spawns || [];
  const merch = sources?.merchants || {};
  const merchBuy: any[] = merch.buy || [];
  const merchCraft: any[] = merch.craft || [];
  const usedIn: any[] = sources?.used_in || [];
  const quests = sources?.quests || {};
  const questRows: any[] = [...(quests.rewarded_by || []), ...(quests.required_by || [])];

  return (
    <div>
      <div className="relative max-w-xl mx-auto mb-5">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search an item — swords, ores, keys, quest items…" className={`${inputCls} w-full`} />
        {searching && <p className="text-white/40 text-xs mt-1">Searching…</p>}
        {results && results.length > 0 && (
          <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-[#e6c65a]/30 bg-[#0f2219] shadow-2xl max-h-72 overflow-auto">
            {results.map(r => (
              <button key={r.id} onClick={() => pick(r)} className="w-full text-left px-3 py-2 hover:bg-white/5 flex items-center gap-2">
                {r.icon_url ? <img src={r.icon_url} alt="" loading="lazy" className="w-7 h-7 object-contain shrink-0" /> : <span className="w-7 h-7 shrink-0" />}
                <span className="min-w-0">
                  <span className="block text-sm text-[#f3ecd0] truncate">{r.name}</span>
                  <span className="block text-[11px] text-white/45">{r.subtitle || r.rarity || 'item'}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        {results && results.length === 0 && !searching && <p className="text-white/40 text-xs mt-1">No items match.</p>}
      </div>

      {!item && <p className="text-white/40 italic text-center py-10">Pick an item to see everything that can drop it — monsters, chests and world spawns, with rates.</p>}
      {item && (
        <div className="max-w-4xl mx-auto flex flex-col gap-4">
          <div className="bb-panel p-4 flex items-center gap-3">
            {item.icon_url && <img src={item.icon_url} alt="" className="w-14 h-14 object-contain" />}
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-bold" style={{ fontFamily: 'Cinzel, serif', color: RARITY_COLOR[item.rarity] || '#f3ecd0' }}>{item.name}</h3>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                <Link href={`/item-check?item=${encodeURIComponent(item.archetype || item.id)}`} className="text-[#bea8f2] font-bold hover:underline">Item Check →</Link>
                <Link href={`/market?item=${encodeURIComponent(item.archetype || item.id)}`} className="text-[#6cc7d4] font-bold hover:underline">Market →</Link>
                {item.rarity && <span className="font-bold" style={{ color: RARITY_COLOR[item.rarity] }}>{item.rarity}</span>}
              </div>
            </div>
            <button onClick={() => { setItem(null); setSources(null); }} aria-label="Close item sources" className="text-white/50 hover:text-white text-xl">×</button>
          </div>
          {err && <LoadError compact message={err} onRetry={() => pick(item)} />}
          {!sources && !err && <p className="text-white/50 text-center py-6">Tracing sources…</p>}

          {sources && (
            <>
              {/* drop calculator */}
              {calc && (
                <div className="bb-panel p-4">
                  <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-2">Drop calculator</p>
                  <p className="text-sm text-white/70 mb-3">
                    Best known rate: <b className="text-[#f3ecd0]">{pct(calc.p)}</b> from {calc.monster}
                    {calc.luck ? ' (Luck applies)' : ''} — per drop attempt.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 mb-3">
                    <label className="text-xs text-white/60">Mode
                      <select value={mode} onChange={e => setMode(e.target.value)} className="ml-1 px-2 py-1 bg-[#0a1610] border border-[#e8c35a]/40 rounded text-sm text-[#f3ecd0]">
                        <option value="best">Best rate</option>
                        <option value="normal">Normal</option>
                        <option value="hr">High Roller</option>
                        <option value="s2r">Squire to Riches</option>
                        <option value="adv">Adventure</option>
                      </select>
                    </label>
                    <label className="text-xs text-white/60">Runs <input type="number" min={1} max={1000} value={attempts} onChange={e => setAttempts(Math.max(1, +e.target.value || 1))} className="w-20 ml-1 px-2 py-1 bg-[#0a1610] border border-[#e8c35a]/40 rounded text-sm text-[#f3ecd0]" /></label>
                    <label className="text-xs text-white/60">Party size <input type="number" min={1} max={6} value={party} onChange={e => setParty(Math.min(6, Math.max(1, +e.target.value || 1)))} className="w-16 ml-1 px-2 py-1 bg-[#0a1610] border border-[#e8c35a]/40 rounded text-sm text-[#f3ecd0]" /></label>
                    <span className="text-white/40 text-xs">= {attempts * party} rolls</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="flex-1 h-3 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, calc.chance * 100)}%`, background: calc.chance >= 0.5 ? '#6fcf8a' : calc.chance >= 0.1 ? '#e8c35a' : '#f87171' }} />
                    </div>
                    <span className="font-bold tabular-nums text-[#f3ecd0] w-20 text-right">{pct(calc.chance)}</span>
                  </div>
                  <p className="text-xs text-white/45 mt-2">Chance of at least one drop · expected drops: {calc.expected.toFixed(2)}</p>
                  <div className="flex gap-2 mt-2">
                    {[10, 25, 50, 100].map(n => {
                      const c = 1 - Math.pow(1 - calc.p, n * party);
                      return <button key={n} onClick={() => setAttempts(n)} className={`px-2 py-0.5 rounded text-[11px] font-bold border ${attempts === n ? 'bg-[#e8c35a]/20 border-[#e8c35a] text-[#e8c35a]' : 'border-white/15 text-white/50'}`}>{n} runs · {pct(c)}</button>;
                    })}
                  </div>
                </div>
              )}

              {/* monster drops */}
              <div className="bb-panel p-4">
                <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-2">Monster drops ({drops.length})</p>
                {drops.length === 0 && <p className="text-white/40 text-sm">No monster drops recorded.</p>}
                <div className="space-y-2">
                  {drops.map((d, i) => {
                    const mid = d.variant_id || d.monster_id;
                    return (
                      <div key={mid || i} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/5 pb-2 last:border-0">
                        {mid
                          ? <a href={`/compendium?tab=monsters&open=${encodeURIComponent(mid)}`} className="text-sm font-semibold text-[#f3ecd0] hover:text-[#e8c35a] hover:underline" title="Open this monster in the Compendium">{d.name || mid}</a>
                          : <span className="text-sm font-semibold text-[#f3ecd0]">{d.name || 'Unknown'}</span>}
                        <span className="text-xs text-white/60">{pct(rateFor(d, 'best'))}{d.luck_applies ? ' · luck applies' : ''}</span>
                        {(d.tiers || []).filter((t: any) => t.active).map((t: any) => (
                          <span key={t.code} className="text-[10px] px-1.5 py-0.5 rounded border" style={{ borderColor: t.color || '#888', color: t.color || '#aaa' }}>{t.label}: {pct(t.rate)}</span>
                        ))}
                        {(d.rarities || []).length > 0 && (
                          <details className="w-full text-[11px]">
                            <summary className="cursor-pointer text-white/40 hover:text-white/70 select-none">by rarity</summary>
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 pl-2">
                              {d.rarities.map((r: any) => (
                                <span key={r.rarity} style={{ color: RARITY_COLOR[r.rarity] || '#d1d5db' }}>{r.rarity} {pct(r.drop_rate)}</span>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* containers */}
              <div className="bb-panel p-4">
                <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-1">Containers ({containers.length})</p>
                <p className="text-[11px] text-white/40 mb-2">Click a container to see where it spawns.</p>
                {containers.length === 0 && <p className="text-white/40 text-sm">Not found in chests or containers.</p>}
                <div className="flex flex-wrap gap-1.5">
                  {containers.map((c, i) => {
                    const cid = c.container_id || c.id;
                    const active = contDetail?.id === cid;
                    return (
                      <button key={cid || i} onClick={() => openContainer(c)} disabled={contLoading === cid}
                        className={`px-2 py-1 rounded border text-xs transition-colors ${active ? 'bg-[#e8c35a]/20 border-[#e8c35a] text-[#e8c35a]' : 'bg-white/5 border-white/10 text-white/70 hover:border-[#e6c65a]/50 hover:text-[#f3ecd0]'}`}>
                        {c.name || c.container_name || cid || 'Container'}{contLoading === cid ? ' …' : ''}{c.drop_rate != null && c.drop_rate !== 1 ? ` · ${pct(c.drop_rate)}` : ''}
                      </button>
                    );
                  })}
                </div>
                {contDetail && (
                  <div className="mt-3 pt-3 border-t border-white/10">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-sm font-semibold text-[#f3ecd0]">{contDetail.name} — spawn rooms</p>
                      <a href={`/compendium?tab=containers&c=${encodeURIComponent(contDetail.id)}`} className="text-[#bea8f2] text-xs font-bold hover:underline">Open in Compendium →</a>
                    </div>
                    {contDetail.locs.length === 0 && <p className="text-white/40 text-xs">No spawn data.</p>}
                    <div className="space-y-2">
                      {contDetail.locs.map((l: any, i: number) => {
                        const map = mapForDungeon(l.dungeon);
                        return (
                          <div key={l.dungeon || i}>
                            <p className="text-xs font-semibold text-white/70 mb-1">{map?.name || prettyId(l.dungeon)}{map ? '' : ` · ${prettyId(l.dungeon)}`}</p>
                            <div className="flex flex-wrap gap-1.5">
                              {(l.modules || []).map((mod: any) => (
                                <a key={mod.id} href={map ? mapLink(map.id, mod.id, contDetail.name) : '#'} className={locChip} title="Open this room on the map, filtered to this container">
                                  {mod.name || prettyId(mod.id)}{mod.spawn_count > 1 ? ` ×${mod.spawn_count}` : ''}
                                </a>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* world spawns */}
              <div className="bb-panel p-4">
                <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-2">World spawns ({spawns.length})</p>
                {spawns.length === 0 && <p className="text-white/40 text-sm">No world-spawn locations.</p>}
                <div className="space-y-2">
                  {spawns.map((s, i) => (
                    <div key={s.world_spawn_id || i} className="text-sm">
                      <span className="text-[#f3ecd0] font-semibold">{s.name}</span>
                      <span className="text-white/50 text-xs"> · {pct(s.spawn_rate ?? 0)}{s.spawn_count > 1 ? ` ×${s.spawn_count}` : ''}</span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {(s.locations || []).flatMap((l: any) => (l.modules || []).map((m: any) => {
                          const map = mapForDungeon(l.dungeon);
                          return map ? (
                            <a key={m.id} href={mapLink(map.id, m.id, undefined, 'loot')} className={locChip} title="Open this room on the map, showing only loose-loot pins">
                              {m.name || prettyId(m.id)}{l.dungeon ? ` · ${prettyId(l.dungeon)}` : ''}
                            </a>
                          ) : (
                            <span key={m.id} className={locChip}>{m.name || prettyId(m.id)}{l.dungeon ? ` · ${prettyId(l.dungeon)}` : ''}</span>
                          );
                        }))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* merchants */}
              {(merchBuy.length > 0 || merchCraft.length > 0) && (
                <div className="bb-panel p-4">
                  <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-2">Merchants</p>
                  <div className="space-y-2">
                    {merchBuy.map((m, i) => (
                      <div key={`b${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <span className="text-[#f3ecd0] font-semibold">{m.name || prettyId(m.merchant_id)}</span>
                        <span className="text-xs text-white/60">sells for {costText(m.costs || m.materials || [])}{m.item_count > 1 ? ` ×${m.item_count}` : ''}{m.rarity && m.rarity !== 'common' ? ` · ${m.rarity}` : ''}</span>
                      </div>
                    ))}
                    {merchCraft.map((m, i) => (
                      <div key={`c${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <span className="text-[#f3ecd0] font-semibold">{m.name || prettyId(m.merchant_id)}</span>
                        <span className="text-xs text-white/60">crafts it: {costText(m.costs || m.materials || [])}</span>
                        {CRAFTING_ENABLED && <Link href="/crafting" className="text-[#bea8f2] text-xs font-bold hover:underline">Crafting →</Link>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* crafting uses + quests */}
              {(usedIn.length > 0 || questRows.length > 0) && (
                <div className="bb-panel p-4">
                  <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-2">Also</p>
                  <div className="space-y-2">
                    {usedIn.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-white/60 mb-1">Crafting material for</p>
                        <div className="flex flex-wrap gap-1.5">
                          {usedIn.map((u, i) => (
                            <ItemLink key={u.item_id || i} id={u.archetype || u.item_id} name={`${u.name || u.item_id}${u.amount > 1 ? ` ×${u.amount}` : ''}`} icon={u.icon_url} />
                          ))}
                        </div>
                      </div>
                    )}
                    {questRows.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-white/60 mb-1">Quests</p>
                        <div className="flex flex-wrap gap-1.5">
                          {questRows.map((qq, i) => (
                            <span key={i} className={locChip}>{qq.name || prettyId(qq.id || qq.quest_id)}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Containers tab ----------

function ContainerCard({ c, onOpen }: { c: any; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="bb-panel bb-card p-3 flex items-center gap-3 text-left w-full hover:border-[#e6c65a]/50 transition-colors">
      {c.icon_url
        ? <img src={c.icon_url} alt="" loading="lazy" className="w-11 h-11 object-contain shrink-0" />
        : <span className="w-11 h-11 rounded bg-white/5 shrink-0 flex items-center justify-center text-white/25 text-lg" style={{ fontFamily: 'Cinzel, serif' }}>?</span>}
      <div className="min-w-0 flex-1">
        <p className="text-[#f3ecd0] font-bold text-sm truncate">{c.name}</p>
        <p className="text-[11px] text-white/40 truncate">{c.model_url ? '3D model · ' : ''}{(c.dungeons || []).map((d: string) => prettyId(d)).join(', ') || 'loot container'}</p>
      </div>
      {c.spawn_count > 1 && <span className="text-[11px] text-white/40 shrink-0" title="Spawn points">×{c.spawn_count}</span>}
    </button>
  );
}

function ContainerDetail({ c, onClose }: { c: any; onClose: () => void }) {
  useEscape(true, onClose);
  const [detail, setDetail] = useState<any>(null);
  const [err, setErr] = useState('');
  const [lq, setLq] = useState('');
  const [showAll, setShowAll] = useState(false);
  const { mapForDungeon } = useDungeonMaps();

  useEffect(() => {
    let dead = false;
    setDetail(null); setErr(''); setLq(''); setShowAll(false);
    ddb(`v2/containers/${encodeURIComponent(c.id)}?locale=en`)
      .then(j => { if (!dead) setDetail(bodyOf(j)); })
      .catch(e => { if (!dead) setErr(e.message); });
    return () => { dead = true; };
  }, [c.id]);

  const d = detail || c;
  const drops: any[] = useMemo(() => {
    const list = [...(d?.drops || [])];
    list.sort((a, b) => (b.drop_rate ?? 0) - (a.drop_rate ?? 0));
    const term = lq.trim().toLowerCase();
    return term ? list.filter(x => (x.name || '').toLowerCase().includes(term)) : list;
  }, [d, lq]);
  const locs: any[] = d?.locations || [];
  const visible = showAll ? drops : drops.slice(0, 80);

  return (
    <div className="fixed inset-0 z-[9998] bg-black/75 flex items-start justify-center p-3 sm:p-6 overflow-y-auto" onClick={onClose}>
      <div className="bb-panel rounded-xl w-full max-w-4xl my-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 p-4 pb-0">
          <div className="flex items-center gap-3 min-w-0">
            {d?.icon_url && <img src={d.icon_url} alt="" className="w-12 h-12 object-contain" />}
            <div className="min-w-0">
              <h3 className="text-[#f3ecd0] font-bold text-xl truncate" style={{ fontFamily: 'Cinzel, serif' }}>{d?.name || c.name}</h3>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#e6c65a]">Loot container{d?.luck ? ' · Luck applies' : ''}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-white/50 hover:text-white text-2xl leading-none" aria-label="Close">×</button>
        </div>

        <div className="grid md:grid-cols-2 gap-4 p-4">
          <div className="flex flex-col gap-3">
            <div className="rounded-lg border border-[#e6c65a]/15 bg-gradient-to-b from-[#0c1710] to-[#07110c] overflow-hidden" style={{ minHeight: 280 }}>
              {d?.model_url ? (
                createElement('model-viewer', {
                  key: d.model_url,
                  src: d.model_url,
                  'camera-controls': '',
                  'auto-rotate': '',
                  'shadow-intensity': '1',
                  'interaction-prompt': 'none',
                  style: { width: '100%', height: 280, background: 'transparent' } as React.CSSProperties,
                })
              ) : d?.icon_url ? (
                <div className="h-[280px] flex items-center justify-center"><img src={d.icon_url} alt="" className="w-32 h-32 object-contain" /></div>
              ) : (
                <div className="h-[280px] flex items-center justify-center text-white/30 text-sm">No model</div>
              )}
            </div>
            {err && <p className="text-red-300 text-sm">{err}</p>}
            {!detail && !err && <p className="text-white/40 text-sm">Loading…</p>}
          </div>

          <div className="flex flex-col gap-3 min-w-0">
            <div className="bb-panel p-3">
              <div className="flex items-center justify-between gap-2 mb-1">
                <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em]">Contents {drops.length ? `(${drops.length})` : ''}</p>
                <input value={lq} onChange={e => setLq(e.target.value)} placeholder="Filter…" className="px-2 py-1 bg-[#0a1610] border border-[#e8c35a]/30 rounded text-xs text-[#f3ecd0] w-28" />
              </div>
              {!detail && !err && <p className="text-white/40 text-sm">Loading…</p>}
              {detail && drops.length === 0 && <p className="text-white/40 text-sm">No loot data.</p>}
              <div className="grid sm:grid-cols-2 gap-x-2 max-h-72 overflow-y-auto pr-1">
                {visible.map((l) => (
                  <div key={l.item_id || l.name} className="flex items-center justify-between gap-2 px-2 py-1 rounded hover:bg-white/5">
                    <ItemLink id={l.archetype || l.item_id} name={l.name} icon={l.icon_url} />
                    <span className="text-xs font-bold tabular-nums shrink-0" style={{ color: RARITY_COLOR[l.rarity] || '#d1d5db' }}>
                      {pct(l.rarity_drop_rate ?? l.drop_rate ?? 0)}{(l.counts?.length > 1) ? ` ×${l.counts[0]}–${l.counts[l.counts.length - 1]}` : ''}
                    </span>
                  </div>
                ))}
              </div>
              {drops.length > 80 && (
                <button onClick={() => setShowAll(s => !s)} className="mt-1 text-[#bea8f2] text-xs font-bold hover:underline">
                  {showAll ? 'Show less' : `Show all ${drops.length}`}
                </button>
              )}
            </div>

            <div className="bb-panel p-3">
              <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-1">Where it spawns</p>
              {!detail && !err && <p className="text-white/40 text-sm">Loading…</p>}
              {detail && locs.length === 0 && <p className="text-white/40 text-sm">No known spawn locations.</p>}
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {locs.map((l: any, i: number) => {
                  const map = mapForDungeon(l.dungeon);
                  return (
                    <div key={l.dungeon || i}>
                      <p className="text-xs font-semibold text-white/70 mb-1">{map?.name || prettyId(l.dungeon)}{map ? '' : ` · ${prettyId(l.dungeon)}`}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(l.modules || []).map((mod: any) => (
                          <a key={mod.id} href={map ? mapLink(map.id, mod.id, d?.name || c.name) : '#'} className={locChip} title="Open this room on the map, filtered to this container">
                            {mod.name || prettyId(mod.id)}{mod.spawn_count > 1 ? ` ×${mod.spawn_count}` : ''}
                          </a>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ContainersTab() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [dun, setDun] = useState('');
  const [modelOnly, setModelOnly] = useState(false);
  const [sort, setSort] = useState<'name' | 'spawns'>('name');
  const [open, setOpen] = useState<any | null>(null);
  const openParam = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') openParam.current = new URLSearchParams(window.location.search).get('c');
    let dead = false;
    ddbAll('v2/containers?limit=50&locale=en')
      .then(r => {
        if (dead) return;
        setRows(r);
        const want = openParam.current;
        const c = want && r.find(x => x.id === want);
        if (c) { setOpen(c); ensureModelViewer(); openParam.current = null; }
      })
      .catch(e => { if (!dead) setErr(e.message); });
    return () => { dead = true; };
  }, []);

  const dungeons = useMemo(() => {
    const s = new Set<string>();
    (rows || []).forEach(c => (c.dungeons || []).forEach((d: string) => s.add(d)));
    return [...s].sort();
  }, [rows]);

  const list = useMemo(() => {
    if (!rows) return [];
    const term = q.trim().toLowerCase();
    const g = rows.filter(c => {
      if (term && !(c.name || '').toLowerCase().includes(term) && !c.id.toLowerCase().includes(term.replace(/\s+/g, '_'))) return false;
      if (dun && !(c.dungeons || []).includes(dun)) return false;
      if (modelOnly && !c.model_url) return false;
      return true;
    });
    g.sort((a, b) => sort === 'spawns'
      ? (b.spawn_count || 0) - (a.spawn_count || 0) || (a.name || '').localeCompare(b.name || '')
      : (a.name || '').localeCompare(b.name || ''));
    return g;
  }, [rows, q, dun, modelOnly, sort]);

  const selCls = 'px-2 py-1.5 bg-[#0a1610] border border-[#e8c35a]/30 rounded text-xs text-[#f3ecd0]';

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search containers — chests, corpses, plants…" className={`${inputCls} w-64`} />
        <select value={dun} onChange={e => setDun(e.target.value)} className={selCls}>
          <option value="">All dungeons</option>
          {dungeons.map(d => <option key={d} value={d}>{prettyId(d)}</option>)}
        </select>
        <button onClick={() => setModelOnly(m => !m)} className={chip(modelOnly, '#6cc7d4')} style={chipStyle(modelOnly, '#6cc7d4')}>3D model</button>
        <select value={sort} onChange={e => setSort(e.target.value as 'name' | 'spawns')} className={selCls}>
          <option value="name">Sort: A–Z</option>
          <option value="spawns">Sort: most spawns</option>
        </select>
        <span className="text-white/40 text-xs ml-auto">{list.length} containers</span>
      </div>
      {rows === null && !err && <p className="text-white/50 text-center py-10">Opening the containers…</p>}
      {err && <LoadError compact message="The containers didn't answer." onRetry={() => window.location.reload()} />}
      {rows && list.length === 0 && <p className="text-white/40 italic text-center py-10">No containers match.</p>}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {list.map(c => <ContainerCard key={c.id} c={c} onOpen={() => { setOpen(c); ensureModelViewer(); }} />)}
      </div>
      {open && <ContainerDetail c={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

// ---------- page ----------

export default function Compendium() {
  const [tab, setTab] = useState<'monsters' | 'loot' | 'containers'>(() => {
    if (typeof window === 'undefined') return 'monsters';
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'loot' || t === 'containers' ? t : 'monsters';
  });
  return (
    <div className="min-h-screen p-3 sm:p-8" style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <div className="max-w-[1400px] mx-auto relative z-10">
        <Header />
        <header className="mb-6 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Compendium</h1>
          <p className="text-[#6cc7d4] italic mb-4" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Everything that hunts you — and everything it drops</p>
          <div className="flex justify-center gap-2 flex-wrap">
            {([['monsters', 'Monsters & bosses'], ['loot', 'Loot & drop rates'], ['containers', 'Containers']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setTab(v)} className={chip(tab === v)} style={chipStyle(tab === v, '#6cc7d4')}>{l}</button>
            ))}
          </div>
        </header>
        {tab === 'monsters' ? <MonstersTab /> : tab === 'containers' ? <ContainersTab /> : <LootTab />}
      </div>
    </div>
  );
}
