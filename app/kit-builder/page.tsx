'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import Header from '../components/Header';
import Loader from '../components/Loader';
import dynamic from 'next/dynamic';
const CharacterViewer = dynamic(() => import('../components/CharacterViewer'), { ssr: false });
import { getCachedItem, fetchItem, subscribeCache, loadCatalog } from '../lib/itemCache';
import { isScrolling, onScrollStart } from '../lib/scrollState';
import { computeStats, feedStat, feedPerkEffect, isPercentAttr, type Attrs } from '../lib/stats';
import { getMe } from '../lib/account';
import { getAccountData, putAccountData } from '../lib/accountData';
import { loadWatch, saveWatch } from '../lib/watchlist';
import { RARITY_CODES, encodeKitPayload, decodeKitPayload } from '../lib/kitPayload';
import { useEscape } from '../lib/useEscape';
import { loadSpellCatalog, loadMergeRecipes, spellForClass, memorySkills, wheelsFromPayload, mergedFromWheels, sameWheelMerges, type Wheels, type MergeRecipe } from '../lib/spells';

const RARITY_COLORS: Record<string, string> = {
  poor: 'text-gray-500', common: 'text-gray-300', uncommon: 'text-green-300',
  rare: 'text-blue-300', epic: 'text-purple-300', legendary: 'text-orange-300',
  unique: 'text-yellow-300', artifact: 'text-red-400',
};

const RARITY_HEX: Record<string, string> = {
  poor: '#6b7280', common: '#d1d5db', uncommon: '#86efac', rare: '#7dd3fc',
  epic: '#c4b5fd', legendary: '#fdba74', unique: '#fde047', artifact: '#f87171',
};

// Simple line silhouettes shown in empty gear slots (24x24, stroke only)
function SlotGlyph({ kind, className = '' }: { kind: string; className?: string }) {
  const paths: Record<string, string> = {
    primary: 'M5 19 L15 9 M13 7 L17 11 M15 9 L19 5 L19 8 M4 20 L7 17',
    secondary: 'M12 3 L19 6 V12 C19 16 16 19 12 21 C8 19 5 16 5 12 V6 Z',
    head: 'M5 14 C5 8 8 5 12 5 C16 5 19 8 19 14 V18 H15 V14 H9 V18 H5 Z',
    chest: 'M8 4 L4 8 V12 H7 V20 H17 V12 H20 V8 L16 4 C15 6 9 6 8 4 Z',
    hands: 'M8 20 V11 M11 20 V7 M14 20 V8 M17 20 V11 M8 11 L6 9 M8 20 H17',
    legs: 'M7 4 H17 L16 20 H13 L12 10 L11 20 H8 Z',
    foot: 'M8 4 V14 L4 17 V20 H16 V16 H12 V4 Z',
    ring: 'M12 9 A6 6 0 1 0 12 21 A6 6 0 1 0 12 9 M10 6 L12 3 L14 6 L12 9 Z',
    necklace: 'M5 4 C5 13 8 15 12 15 C16 15 19 13 19 4 M12 15 L9 19 L12 22 L15 19 Z',
    back: 'M7 4 H17 L20 20 H4 Z M9 4 C9 8 15 8 15 4',
    utility: 'M10 3 H14 M11 3 V8 L6 18 C5 20 6 21 8 21 H16 C18 21 19 20 18 18 L13 8 V3',
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={paths[kind] || paths.utility} />
    </svg>
  );
}

const SECTIONS: { title: string; slots: { key: string; label: string; slots: string[] }[] }[] = [
  {
    title: 'Weapons',
    slots: [
      { key: 'w1main', label: 'Weapon Set 1 · Main', slots: ['primary'] },
      { key: 'w1off', label: 'Weapon Set 1 · Off-Hand', slots: ['secondary'] },
      { key: 'w2main', label: 'Weapon Set 2 · Main', slots: ['primary'] },
      { key: 'w2off', label: 'Weapon Set 2 · Off-Hand', slots: ['secondary'] },
    ],
  },
  {
    title: 'Armor',
    slots: [
      { key: 'head', label: 'Head', slots: ['head'] },
      { key: 'chest', label: 'Chest', slots: ['chest'] },
      { key: 'hands', label: 'Hands', slots: ['hands'] },
      { key: 'legs', label: 'Legs', slots: ['legs'] },
      { key: 'feet', label: 'Feet', slots: ['foot'] },
    ],
  },
  {
    title: 'Jewelry',
    slots: [
      { key: 'ring1', label: 'Ring 1', slots: ['ring'] },
      { key: 'ring2', label: 'Ring 2', slots: ['ring'] },
      { key: 'amulet', label: 'Amulet', slots: ['necklace'] },
    ],
  },
  {
    title: 'Cloak',
    slots: [{ key: 'back', label: 'Back', slots: ['back'] }],
  },
  {
    title: 'Utility',
    slots: [
      { key: 'u3a', label: 'Utility 3 · A', slots: ['utility'] },
      { key: 'u3b', label: 'Utility 3 · B', slots: ['utility'] },
      { key: 'u3c', label: 'Utility 3 · C', slots: ['utility'] },
      { key: 'u4a', label: 'Utility 4 · A', slots: ['utility'] },
      { key: 'u4b', label: 'Utility 4 · B', slots: ['utility'] },
      { key: 'u4c', label: 'Utility 4 · C', slots: ['utility'] },
    ],
  },
];
// Spell school colours (DarkerDB source_type)
const SPELL_COLORS: Record<string, string> = {
  fire: '#f97316', ice: '#67e8f9', lightning: '#facc15', air: '#cbd5e1', earth: '#a3875a',
  arcane: '#a78bfa', divine: '#fde68a', light: '#fff4b0', dark: '#7e3ff2', evil: '#e11d48', spirit: '#5eead4',
};
const spellColor = (t?: string) => SPELL_COLORS[(t || '').toLowerCase()] || '#94a3b8';

interface InfoTip { x: number; y: number; title: string; sub?: string; desc?: string; color: string }

// Square slot in the same style as the gear tiles
function SlotTile({ icon, color, empty, label, onClick, onEnter, onLeave, size = 56 }: {
  icon?: string; color: string; empty?: boolean; label: string; size?: number;
  onClick?: () => void; onEnter?: (e: React.MouseEvent<HTMLElement>) => void; onLeave?: () => void;
}) {
  return (
    <button type="button" onClick={onClick} onMouseEnter={onEnter} onMouseLeave={onLeave} aria-label={label}
      style={{ width: size, height: size, ...(empty ? {} : { borderColor: color, boxShadow: `0 0 10px ${color}44, inset 0 0 12px ${color}22` }) }}
      className={`rounded-md border flex items-center justify-center transition-all shrink-0 ${empty ? 'bg-[#07110c]/80 border-[#e6c65a]/15 border-dashed cursor-default' : 'bg-gradient-to-b from-[#1b2b21] to-[#0c1710] hover:brightness-125'}`}>
      {!empty && icon && <img src={icon} alt="" className="w-[84%] h-[84%] object-contain" />}
    </button>
  );
}

// One block per memory slot; each memorised spell fills as many blocks as its tier, in its school's colour
function MemoryBar({ capacity, spells }: { capacity: number; spells: { name: string; tier: number; type?: string }[] }) {
  const cells: { color: string; label: string; first: boolean }[] = [];
  for (const sp of spells) for (let i = 0; i < sp.tier; i++) cells.push({ color: spellColor(sp.type), label: `${sp.name} · T${sp.tier}${sp.type ? ` · ${sp.type}` : ''}`, first: i === 0 });
  const total = Math.max(capacity, cells.length);
  const legend = new Map<string, number>();
  for (const sp of spells) legend.set(sp.type || 'other', (legend.get(sp.type || 'other') || 0) + sp.tier);
  return (
    <div className="w-full">
      <div className="flex items-stretch gap-[2px] sm:gap-[3px]" role="img" aria-label={`Memory ${cells.length}${capacity ? ` of ${capacity}` : ''}`}>
        {Array.from({ length: total }).map((_, i) => {
          const c = cells[i];
          const over = capacity > 0 && i >= capacity;
          return (
            <div key={i} title={c ? c.label : 'Free memory slot'}
              style={c ? { background: `linear-gradient(180deg, ${c.color}, ${c.color}99)`, borderColor: over ? '#ef4444' : `${c.color}`, boxShadow: `0 0 8px ${c.color}55`, marginLeft: c.first && i > 0 ? 5 : 0 } : undefined}
              className={`h-6 flex-1 min-w-0 max-w-[26px] rounded-[3px] border ${c ? '' : 'bg-[#07110c]/80 border-[#e6c65a]/20'} ${over ? 'ring-1 ring-red-500' : ''}`} />
          );
        })}
      </div>
      {legend.size > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
          {[...legend.entries()].map(([t, n]) => (
            <span key={t} className="flex items-center gap-1.5 text-[11px] text-white/60 capitalize">
              <span className="w-2.5 h-2.5 rounded-[2px]" style={{ background: spellColor(t) }} />{t} {n}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Collapsible picker so long perk, skill and spell lists stay out of the way until opened
function Drawer({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border border-white/10 bg-white/[0.02]">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-2 px-3 py-2 text-xs font-bold text-[#e6c65a] hover:bg-white/[0.03] rounded-lg">
        <span>{title}</span>
        <span className="flex items-center gap-2 text-white/40 font-normal">{hint}<span aria-hidden className="inline-block transition-transform group-open:rotate-180">▾</span></span>
      </summary>
      <div className="px-2 pb-2">{children}</div>
    </details>
  );
}

// Spells on one wheel, laid out in a ring like the in-game spell wheel
function WheelRing({ label, children, count }: { label: string; count: number; children: React.ReactNode[] }) {
  const size = 150, tile = count > 8 ? 32 : 38, r = (size - tile) / 2 - 2;
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <div className="absolute inset-[16px] rounded-full border border-dashed border-[#e6c65a]/20" />
      <div className="absolute inset-0 flex items-center justify-center text-[#e6c65a]/50 text-sm font-bold" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>{count ? label : 'Empty'}</div>
      {children.map((c, i) => {
        const a = (2 * Math.PI * i) / Math.max(1, count) - Math.PI / 2;
        return <div key={i} className="absolute" style={{ left: size / 2 + r * Math.cos(a) - tile / 2, top: size / 2 + r * Math.sin(a) - tile / 2, width: tile, height: tile }}>{c}</div>;
      })}
    </div>
  );
}

// Backpack grid: 10 columns x 5 rows (counted on two DarkerDB community builds; may vary with the backpack item)
const BAG_COLS = 10;
const BAG_ROWS = 5;
const BAG_CELL = 34; // px
const MAX_SKILLS = 2; // skill slots, from the wiki; not yet checked in game
const MAX_WHEEL_SPELLS = 5; // spells per wheel (Krisa, 2026-12-20)

const ALL_SLOTS = SECTIONS.flatMap(s => s.slots);
// Off-hand keys that can be occupied by a two-handed main-hand weapon
const OFF_HAND_OF: Record<string, string> = { w1off: 'w1main', w2off: 'w2main' };

const stripP = (s: string) => String(s).replace(/^(primary_|secondary_|effect_)/, '').replace(/_/g, ' ');



interface BagEntry {
  archetype: string;
  rarity: string;
  itemId: string;
  qty: number;
  fairValue: number | null;
  lowestAsk: number | null;
  patientValue: number | null;
}

// Live price for one item (optionally with rolled stats): fair value + cheapest active listing + recent sale average
async function priceFor(itemId: string, rolls: { attribute_id: string; value: number }[] = []) {
  try {
    const slug = (id: string) => id.replace(/^id\.attribute\./, '');
    const pcParams = new URLSearchParams({ item_id: itemId, locale: 'en' });
    // The market API can't filter by rolled stats — pull the cheapest 50 and
    // match client-side (same approach as the home watchlist).
    const mParams = new URLSearchParams({ item_id: itemId, limit: '50', sort: 'price:asc', locale: 'en', has_expired: 'false', listing_state: 'active' });
    for (const ra of rolls) {
      pcParams.set(`attributes[${slug(ra.attribute_id)}]`, String(ra.value));
    }
    const [pc, m] = await Promise.all([
      fetch(`/api/ddb/v2/price-checks?${pcParams}`).then(r => (r.ok ? r.json() : null)),
      fetch(`/api/ddb/v2/market?${mParams}`).then(r => (r.ok ? r.json() : null)),
    ]);
    const wanted = rolls.map(ra => [slug(ra.attribute_id), ra.value] as [string, number]);
    const matchListing = (m?.body || []).find((l: any) => {
      const attrs = l.attributes || {};
      return wanted.every(([s, v]) =>
        Object.keys(attrs).some(k => (k === s || k.endsWith('_' + s)) && (attrs[k] ?? -Infinity) >= v));
    });
    const sales = (pc?.body?.similar_sales || []).map((s: any) => s.price).filter((p: any) => typeof p === 'number' && p > 0);
    const patientValue = sales.length ? sales.reduce((a: number, b: number) => a + b, 0) / sales.length : null;
    return {
      fairValue: (pc?.body?.valuation?.fair_value ?? null) as number | null,
      lowestAsk: (matchListing?.price ?? null) as number | null,
      patientValue: patientValue as number | null,
    };
  } catch {
    return { fairValue: null, lowestAsk: null, patientValue: null };
  }
}

// Item archetype -> can this class use it? (empty/absent requirement = any class)
const classCanUse = (req: string[] | undefined, cls: string) =>
  !cls || !req?.length || req.includes(cls) || req.includes(cls.replace(/^id\.class\./, ''));

interface Piece {
  archetype: string;
  rarity: string;
  itemId: string;
  rolls: { attribute_id: string; label: string; value: number }[];
  availAttrs: any[];
  numSecondary: number;
  fairValue: number | null;
  lowestAsk: number | null;
  patientValue: number | null;
}

function SearchDropdown({ label, options, value, onChange, width = 'w-64' }: {
  label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; width?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The list is portaled to <body>, so a press inside it must not count as an outside click
    const handler = (e: MouseEvent) => { const t = e.target as Node; if (ref.current && !ref.current.contains(t) && !(popRef.current && popRef.current.contains(t))) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  const filtered = search ? options.filter(o => o.label.toLowerCase().includes(search.toLowerCase())) : options;
  const toggleOpen = () => {
    if (!open && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setPosition({ top: rect.bottom, left: rect.left, width: rect.width });
    }
    setOpen(!open);
  };
  return (
    <div ref={ref} className="relative">
      <button onClick={toggleOpen} className={`px-3 py-2 bg-white/10 border rounded text-sm flex items-center justify-between gap-2 ${width} ${value ? 'border-yellow-400/60 text-yellow-300' : 'border-white/20 text-white/80 hover:bg-white/20'}`}>
        <span className="truncate">{options.find(o => o.value === value)?.label || label}</span>
        <svg className="w-3 h-3 opacity-60 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open && position && typeof document !== 'undefined' && createPortal(
        <div
          ref={popRef}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[99999] bg-[#14181f] border border-white/20 rounded shadow-2xl"
          style={{ top: position.top, left: position.left, minWidth: position.width, maxWidth: '280px' }}
        >
          <div className="p-2 border-b border-white/10">
            <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search..." className="w-full px-2 py-1 bg-white/10 border border-white/20 rounded text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/40" />
          </div>
          <div className="max-h-60 overflow-y-auto">
            {filtered.map(o => (
              <button key={o.value} onClick={() => { onChange(o.value); setOpen(false); setSearch(''); setPosition(null); }} className={`w-full px-3 py-1.5 text-left text-sm hover:bg-white/10 capitalize ${value === o.value ? 'text-yellow-300 bg-white/5' : 'text-white/90'}`}>{o.label}</button>
            ))}
            {filtered.length === 0 && <p className="px-3 py-2 text-sm text-white/40 italic">No matches</p>}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default function KitBuilder() {
  const [classes, setClasses] = useState<any[]>([]);
  const [cls, setCls] = useState('');
  const [skins, setSkins] = useState<any[]>([]);
  const [skin, setSkin] = useState('');
  const [perks, setPerks] = useState<any[]>([]);
  const [pickedPerks, setPickedPerks] = useState<string[]>([]);
  const [pickedSkills, setPickedSkills] = useState<string[]>([]);
  const [wheels, setWheels] = useState<Wheels>([[], []]);
  const pickedSpells = [...wheels[0], ...wheels[1]];
  const [recipes, setRecipes] = useState<MergeRecipe[]>([]);
  const [spells, setSpells] = useState<any[]>([]);
  const [bag, setBag] = useState<BagEntry[]>([]);
  const pickedSkin = skins.find(s => s.id === skin);
  const skinModelUrl: string | null = pickedSkin?.has_model && pickedSkin?.model_url ? pickedSkin.model_url : null;
  useEffect(() => {
    if (!skinModelUrl || typeof document === 'undefined') return;
    if (document.getElementById('model-viewer-script')) return;
    const sc = document.createElement('script');
    sc.id = 'model-viewer-script';
    sc.type = 'module';
    sc.src = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js';
    document.head.appendChild(sc);
  }, [skinModelUrl]);
  const [bagDraft, setBagDraft] = useState({ archetype: '', rarity: '', qty: 1 });
  const [bagAdding, setBagAdding] = useState(false);
  const [itemOptions, setItemOptions] = useState<{ value: string; label: string; rarities: string[]; slot: string; hand?: string; reqClass?: string[] }[]>([]);
  const [kit, setKit] = useState<Record<string, Piece>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ archetype: string; rarity: string; rolls: any[]; availAttrs: any[]; numSecondary: number } | null>(null);
  const [loadingItems, setLoadingItems] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; piece: Piece } | null>(null);
  useEffect(() => onScrollStart(() => setTip(null)), []);
  const [copied, setCopied] = useState(false);
  const [buyCopied, setBuyCopied] = useState(false);
  const [me, setMe] = useState<any>(undefined);
  const [savedKits, setSavedKits] = useState<{ name: string; kit: string; cls: string }[]>([]);
  const [pubOpen, setPubOpen] = useState(false);
  useEscape(pubOpen, () => setPubOpen(false));
  const [editKitId, setEditKitId] = useState('');
  const [pubForm, setPubForm] = useState({ name: '', description: '', gamemode: '' });
  const [gmOptions, setGmOptions] = useState<string[]>(['Normals', 'High Roller', 'Arena']);
  const [pubMsg, setPubMsg] = useState('');
  const [pubTags, setPubTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [tagSuggestions, setTagSuggestions] = useState<{ tag: string; count: number }[] | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  useEscape(sendOpen, () => setSendOpen(false));
  const [friends, setFriends] = useState<any[] | null>(null);
  useEffect(() => {
    getMe().then(u => {
      setMe(u);
      if (u) getAccountData<{ name: string; kit: string; cls: string }[]>('kits').then(d => { if (Array.isArray(d)) setSavedKits(d); });
    });
  }, []);
  const [viewerFailed, setViewerFailed] = useState(false);
  const [removedNote, setRemovedNote] = useState('');
  const [infoTip, setInfoTip] = useState<InfoTip | null>(null);
  useEffect(() => onScrollStart(() => setInfoTip(null)), []);
  const showInfo = (e: React.MouseEvent<HTMLElement>, d: Omit<InfoTip, 'x' | 'y'>) => {
    if (isScrolling()) return;
    const r = e.currentTarget.getBoundingClientRect();
    setInfoTip({ x: Math.max(8, Math.min(window.innerWidth - 268, r.left + r.width / 2 - 128)), y: r.top, ...d });
  };
  const hideInfo = () => setInfoTip(null);

  // Load kit from ?kit=... on first mount; fall back to the last build seen
  // on this device so closing the tab doesn't lose an unsaved kit.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let encoded = params.get('kit');
    if (!encoded) { try { encoded = localStorage.getItem('kb_last_kit'); } catch { /* ignore */ } }
    const editId = params.get('edit');
    if (editId) {
      setEditKitId(editId);
      fetch(`/rooms/api/kits/${editId}`).then(r => r.ok ? r.json() : null).then(d => {
        if (d) { setPubForm(f => ({ ...f, name: d.name || '', description: d.description || '', gamemode: d.gamemode || '' })); if (Array.isArray(d.tags)) setPubTags(d.tags); }
      }).catch(() => {});
    }
    if (!encoded) return;
    const data = decodeKitPayload(encoded);
    if (!data) return;
    if (data.c) setCls(data.c);
    if (data.s) setSkin(data.s);
    if (Array.isArray(data.p)) setPickedPerks(data.p);
    if (Array.isArray(data.sk)) setPickedSkills(data.sk);
    if (Array.isArray(data.sp) || Array.isArray(data.sw)) setWheels(wheelsFromPayload(data.sp, data.sw));
    if (data.k) {
      const restored: Record<string, Piece> = {};
      for (const [slot, p] of Object.entries(data.k)) {
        if (!p || !p.a || !p.r) continue;
        const code = RARITY_CODES[p.r] || 1001;
        const itemId = `${p.a}_${code}`;
        restored[slot] = {
          archetype: p.a,
          rarity: p.r,
          itemId,
          rolls: (p.rs || []).map((r: any) => ({ attribute_id: r.a, label: '', value: Number(r.v) })),
          availAttrs: [],
          numSecondary: 0,
          fairValue: null,
          lowestAsk: null,
          patientValue: null,
        };
        fetchItem(itemId);
        // Share links carry no prices, so price each restored piece again
        priceFor(itemId, restored[slot].rolls).then(pr => setKit(k => (k[slot] ? { ...k, [slot]: { ...k[slot], ...pr } } : k)));
      }
      setKit(restored);
    }
    if (Array.isArray(data.b)) {
      const entries: BagEntry[] = data.b
        .filter((e: any) => e && e.a && e.r)
        .map((e: any) => ({ archetype: e.a, rarity: e.r, itemId: `${e.a}_${RARITY_CODES[e.r] || 1001}`, qty: Math.max(1, Number(e.q) || 1), fairValue: null, lowestAsk: null, patientValue: null }));
      setBag(entries);
      for (const e of entries) {
        fetchItem(e.itemId);
        priceFor(e.itemId).then(pr => setBag(b => b.map(x => (x.itemId === e.itemId ? { ...x, ...pr } : x))));
      }
    }
  }, []);

  // Keep URL in sync so users can copy the address bar directly, and stash
  // the build locally so a closed tab can be picked back up.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const encoded = encodeKitPayload(cls, skin, pickedPerks, kit, pickedSkills, pickedSpells, bag, wheels);
    try { localStorage.setItem('kb_last_kit', encoded); } catch { /* ignore */ }
    const url = new URL(window.location.href);
    url.searchParams.set('kit', encoded);
    window.history.replaceState({}, '', url.toString());
  }, [kit, pickedPerks, cls, skin, pickedSkills, wheels, bag]);
  const [, forceRender] = useState(0);
  useEffect(() => subscribeCache(() => forceRender(n => n + 1)), []);

  // Classes for the selector + base stats
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/ddb/v2/classes?locale=en&limit=50');
        const d = r.ok ? await r.json() : null;
        setClasses(d?.body || []);
      } catch { /* ignore */ }
    })();
    (async () => {
      try {
        const all: any[] = [];
        let cursor = '';
        for (let i = 0; i < 8; i++) {
          const r = await fetch(`/api/ddb/v2/perks?locale=en&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
          const d = r.ok ? await r.json() : null;
          if (!d?.body?.length) break;
          all.push(...d.body);
          cursor = d.pagination?.next || '';
          if (!cursor) break;
        }
        setPerks(all);
      } catch { /* ignore */ }
    })();
  }, []);

  // All spells (filtered per class below)
  useEffect(() => { loadSpellCatalog().then(setSpells); }, []);
  // Merge recipes for the picked class (Sorcerer has them; others get none)
  useEffect(() => {
    setRecipes([]);
    if (!cls) return;
    let live = true;
    loadMergeRecipes(cls).then(r => { if (live) setRecipes(r); });
    return () => { live = false; };
  }, [cls]);

  // All item archetypes with slot info (shared, cached catalog)
  useEffect(() => {
    loadCatalog().then(all => { setItemOptions(all); setLoadingItems(false); });
  }, []);

  // Load every character skin/race once (the 3D viewer can show any of them with any class)
  useEffect(() => {
    (async () => {
      try {
        const all: any[] = [];
        let cursor = '';
        for (let i = 0; i < 6; i++) {
          const r = await fetch(`/api/ddb/v2/character_skins?locale=en&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
          const d = r.ok ? await r.json() : null;
          if (!d) break;
          all.push(...(d.body || []));
          const next = d.pagination?.next || '';
          if (!next || next === cursor) break;
          cursor = next;
        }
        all.sort((x, y) => String(x.name).localeCompare(String(y.name)));
        setSkins(all);
      } catch { setSkins([]); }
    })();
  }, []);

  // A class can't wear everything: drop equipped pieces the chosen class can't use (class change or shared link)
  useEffect(() => {
    if (!cls || itemOptions.length === 0) return;
    setKit(k => {
      const bad = Object.entries(k).filter(([, p]) => {
        const o = itemOptions.find(x => x.value === p.archetype);
        return o && !classCanUse(o.reqClass, cls);
      });
      if (bad.length === 0) return k;
      const next = { ...k };
      for (const [slot] of bad) delete next[slot];
      const cname = classes.find(c => c.id === cls || c.id === `id.class.${cls}`)?.name || 'this class';
      setRemovedNote(`${cname} can't use ${bad.map(([, p]) => itemOptions.find(x => x.value === p.archetype)?.label || p.archetype).join(', ')}, so ${bad.length > 1 ? 'they were' : 'it was'} removed from the kit.`);
      return next;
    });
  }, [cls, itemOptions, classes, kit]);

  const selectedClass = classes.find(c => c.id === cls || c.id === `id.class.${cls}`) || null;

  const openSlot = (key: string) => {
    const existing = kit[key];
    setEditing(key);
    setDraft(existing ? { archetype: existing.archetype, rarity: existing.rarity, rolls: existing.rolls, availAttrs: existing.availAttrs, numSecondary: existing.numSecondary } : { archetype: '', rarity: '', rolls: [], availAttrs: [], numSecondary: 0 });
  };

  // When draft archetype+rarity chosen, fetch available secondary attrs + fair value via price-check
  useEffect(() => {
    if (!draft?.archetype || !draft?.rarity || !editing) return;
    const itemId = `${draft.archetype}_${RARITY_CODES[draft.rarity]}`;
    (async () => {
      try {
        const [pc, it] = await Promise.all([
          fetch(`/api/ddb/v2/price-checks?item_id=${itemId}&locale=en`).then(r => r.ok ? r.json() : null),
          fetch(`/api/ddb/v2/items/${itemId}?locale=en`).then(r => r.ok ? r.json() : null),
        ]);
        fetchItem(itemId);
        setDraft(d => d ? {
          ...d,
          availAttrs: pc?.body?.available_attributes?.secondary || [],
          numSecondary: it?.body?.num_secondary_attributes ?? pc?.body?.available_attributes?.secondary?.length ?? 0,
          rolls: d.rolls,
        } : d);
      } catch { /* ignore */ }
    })();
  }, [draft?.archetype, draft?.rarity]);

  const savePiece = async () => {
    if (!editing || !draft?.archetype || !draft?.rarity) { setEditing(null); return; }
    setSaving(true);
    const itemId = `${draft.archetype}_${RARITY_CODES[draft.rarity]}`;
    const rolls = draft.rolls.filter(r => r?.attribute_id && !isNaN(r.value));
    try {
      const params = new URLSearchParams({ item_id: itemId, locale: 'en' });
      for (const ra of rolls) params.set(`attributes[${ra.attribute_id.replace(/^id\.attribute\./, '')}]`, String(ra.value));
      const [pc, m] = await Promise.all([
        fetch(`/api/ddb/v2/price-checks?${params}`).then(r => r.ok ? r.json() : null),
        (async () => {
          // No server-side roll filter — match the cheapest 50 client-side.
          const p = new URLSearchParams({ item_id: itemId, limit: '50', sort: 'price:asc', locale: 'en', has_expired: 'false', listing_state: 'active' });
          const r = await fetch(`/api/ddb/v2/market?${p}`);
          return r.ok ? r.json() : null;
        })(),
      ]);
      const wanted = rolls.map(ra => [ra.attribute_id.replace(/^id\.attribute\./, ''), ra.value] as [string, number]);
      const matchListing = (m?.body || []).find((l: any) => {
        const attrs = l.attributes || {};
        return wanted.every(([s, v]) =>
          Object.keys(attrs).some(k => (k === s || k.endsWith('_' + s)) && (attrs[k] ?? -Infinity) >= v));
      });
      const sales = (pc?.body?.similar_sales || []).map((s: any) => s.price).filter((p: any) => typeof p === 'number' && p > 0);
      const piece: Piece = {
        archetype: draft.archetype, rarity: draft.rarity, itemId,
        rolls, availAttrs: draft.availAttrs, numSecondary: draft.numSecondary,
        fairValue: pc?.body?.valuation?.fair_value ?? null,
        lowestAsk: matchListing?.price ?? null,
        patientValue: sales.length ? sales.reduce((a: number, b: number) => a + b, 0) / sales.length : null,
      };
      setKit(k => {
        const n = { ...k, [editing]: piece };
        // Two-handed main weapon occupies the off-hand; unequipping it frees the off-hand
        if (editing === 'w1main' || editing === 'w2main') {
          const off = editing === 'w1main' ? 'w1off' : 'w2off';
          const twoHanded = itemOptions.find(o => o.value === draft.archetype)?.hand === 'two_handed';
          if (twoHanded) delete n[off];
        }
        return n;
      });
    } catch { /* ignore */ }
    setSaving(false);
    setEditing(null);
  };

  const removePiece = (key: string) => setKit(k => { const n = { ...k }; delete n[key]; return n; });

  // Is an off-hand slot blocked because the main hand holds a two-hander?
  const offHandOccupied = (key: string) => {
    const mainKey = OFF_HAND_OF[key];
    const main = mainKey && kit[mainKey];
    if (!main) return false;
    return itemOptions.find(o => o.value === main.archetype)?.hand === 'two_handed';
  };

  const watchPiece = (p: Piece) => {
    try {
      const list = loadWatch();
      const attrs: Record<string, number> = {};
      for (const ra of p.rolls) attrs[ra.attribute_id.replace(/^id\.attribute\./, '')] = ra.value;
      if (!list.some(w => w.itemId === p.itemId && JSON.stringify(w.attrs || {}) === JSON.stringify(attrs))) {
        list.push({ itemId: p.itemId, archetype: p.archetype, rarity: p.rarity, target: null, attrs });
        saveWatch(list);
      }
    } catch { /* ignore */ }
  };

  const shopUrl = (p: Piece) => {
    const sp = new URLSearchParams({ item: p.archetype, rarity: p.rarity });
    for (const ra of p.rolls) sp.set(ra.attribute_id.replace(/^id\.attribute\./, ''), String(ra.value));
    return `/item-check?${sp}`;
  };

  // Aggregate stats: class base + primary attributes + rolls → run through the stat engine
  const statSections = (() => {
    const a: Attrs = { strength: 0, vigor: 0, agility: 0, dexterity: 0, will: 0, knowledge: 0, resourcefulness: 0, moveSpeedFlat: 0, moveSpeedPenalty: 0, moveSpeedPct: 0, enchant: {} };
    if (selectedClass?.stats) {
      const cs = selectedClass.stats;
      // move_speed (300) is already the formula's base; base_health anchors health separately.
      a.baseHealth = typeof cs.base_health === 'number' ? cs.base_health : null;
      a.baseHealthRating = typeof cs.strength === 'number' && typeof cs.vigor === 'number' ? cs.strength * 0.25 + cs.vigor * 0.75 : null;
      for (const [k, v] of Object.entries(cs)) {
        if (k === 'move_speed' || k === 'base_health' || typeof v !== 'number') continue;
        feedStat(a, k, v);
      }
    }
    // Character skin stat modifiers
    const selectedSkin = skins.find(s => s.id === skin);
    if (selectedSkin?.modifiers) {
      for (const [k, v] of Object.entries(selectedSkin.modifiers)) {
        if (typeof v === 'number') feedStat(a, k, v);
      }
    }
    for (const p of Object.values(kit)) {
      const info = getCachedItem(p.itemId);
      if (!info) fetchItem(p.itemId); // ensure detail is loaded — subscribeCache re-renders when it lands
      for (const at of info?.primary_attributes || []) {
        const slug = at.attribute || at.attribute_id || at.name || '';
        const raw = at.min ?? at.value ?? at.minimum ?? at.max ?? 0;
        if (slug && typeof raw === 'number') feedStat(a, slug, isPercentAttr(slug) ? raw / 10 : raw);
      }
      for (const ra of p.rolls) {
        const slug = ra.attribute_id.replace(/^id\.attribute\./, '') || ra.label;
        if (!isNaN(ra.value)) feedStat(a, slug, ra.value);
      }
    }
    // Perk effects — feed each numeric modifier through the stat engine
    for (const pid of pickedPerks) {
      const perk = perks.find(p => p.id === pid);
      for (const fx of perk?.effects || []) {
        for (const [k, v] of Object.entries(fx)) {
          if (k === 'id' || k === 'duration' || k === 'target_type' || typeof v !== 'number') continue;
          feedPerkEffect(a, k, v);
        }
      }
    }
    return computeStats(a);
  })();

  const classSkills: any[] = selectedClass?.skills || [];
  const classPerks = selectedClass ? perks.filter(p => (p.classes || []).some((c: any) => c.id === selectedClass.id) || (p.allowed_classes || []).includes(selectedClass.id) || (p.allowed_classes || []).includes(selectedClass.id.replace(/^id\.class\./, ''))) : [];
  // Merged spells (Sorcerer) can't be picked; they come from one base spell on each wheel.
  const classSpells = spells
    .filter(sp => selectedClass && !sp.is_composite && spellForClass(sp, selectedClass.id))
    .sort((a, b) => (a.tier ?? 99) - (b.tier ?? 99) || String(a.name).localeCompare(String(b.name)));
  // Memory use: each memorised spell costs its tier (wiki; not yet checked in game)
  const memoryUsed = pickedSpells.reduce((n, id) => n + (spells.find(sp => sp.id === id)?.tier ?? 0), 0);
  const memoryCapacity = Number(statSections.flatMap(sec => sec.rows).find(r => r.label === 'Memory Capacity')?.value ?? 0);
  // One wheel per memory skill (Spell Memory I/II, Sorcery I/II)
  const memSkills = memorySkills(classSkills);
  const wheelCount = Math.max(1, memSkills.length);
  const mergesReady = mergedFromWheels(wheels, recipes);
  const mergesBlocked = sameWheelMerges(wheels, recipes);
  const spellById = (id: string) => spells.find(sp => sp.id === id);
  const toggleWheelSpell = (w: 0 | 1, id: string) => setWheels(prev => {
    const here = prev[w].includes(id);
    const next: Wheels = [prev[0].filter(x => x !== id), prev[1].filter(x => x !== id)];
    if (!here) {
      if (next[w].length >= MAX_WHEEL_SPELLS) return prev;
      next[w] = [...next[w], id];
    }
    return next;
  });

  const addToBag = async () => {
    const { archetype, rarity, qty } = bagDraft;
    if (!archetype || !rarity) return;
    const itemId = `${archetype}_${RARITY_CODES[rarity]}`;
    setBagAdding(true);
    fetchItem(itemId);
    const pr = await priceFor(itemId);
    const q = Math.max(1, Math.floor(qty) || 1);
    setBag(b => b.some(e => e.itemId === itemId)
      ? b.map(e => (e.itemId === itemId ? { ...e, qty: e.qty + q, ...pr } : e))
      : [...b, { archetype, rarity, itemId, qty: q, ...pr }]);
    setBagDraft(d => ({ ...d, qty: 1 }));
    setBagAdding(false);
  };

  // Pack backpack items into the 10x5 grid, first free spot, using each item's width x height.
  // One placement per stack (max_stack_size); anything that finds no room is reported as overflow.
  const bagLayout = (() => {
    const used: boolean[] = Array(BAG_COLS * BAG_ROWS).fill(false);
    const placed: { entry: BagEntry; r: number; c: number; w: number; h: number }[] = [];
    let overflow = 0;
    for (const entry of bag) {
      const info = getCachedItem(entry.itemId);
      if (!info) fetchItem(entry.itemId);
      const w = Math.max(1, info?.inventory_width ?? 1);
      const h = Math.max(1, info?.inventory_height ?? 1);
      const stack = Math.max(1, info?.max_stack_size ?? 1);
      for (let u = 0; u < Math.ceil(entry.qty / stack); u++) {
        let done = false;
        for (let r = 0; r + h <= BAG_ROWS && !done; r++) {
          for (let c = 0; c + w <= BAG_COLS && !done; c++) {
            let free = true;
            for (let y = 0; y < h && free; y++) for (let x = 0; x < w && free; x++) if (used[(r + y) * BAG_COLS + c + x]) free = false;
            if (!free) continue;
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) used[(r + y) * BAG_COLS + c + x] = true;
            placed.push({ entry, r, c, w, h });
            done = true;
          }
        }
        if (!done) overflow++;
      }
    }
    return { placed, overflow, usedCells: used.filter(Boolean).length };
  })();
  // Three buy tiers per item: instant = cheapest live ask, fair = market estimate, patient = recent sale average
  const priceAt = (e: { fairValue: number | null; lowestAsk: number | null; patientValue?: number | null }, tier: 'instant' | 'fair' | 'patient') =>
    (tier === 'instant' ? e.lowestAsk ?? e.fairValue ?? e.patientValue
      : tier === 'fair' ? e.fairValue ?? e.lowestAsk ?? e.patientValue
      : e.patientValue ?? e.fairValue ?? e.lowestAsk) ?? 0;
  const bagTier = (tier: 'instant' | 'fair' | 'patient') => bag.reduce((s, e) => s + priceAt(e, tier) * e.qty, 0);
  const kitTier = (tier: 'instant' | 'fair' | 'patient') => Object.values(kit).reduce((s, p) => s + priceAt(p, tier), 0);

  const saveKit = async () => {
    const encoded = new URLSearchParams(window.location.search).get('kit');
    if (!encoded) return;
    const name = window.prompt('Name this kit (e.g. "My main AoE build")');
    if (!name?.trim()) return;
    const clsName = classes.find(c => c.id === cls)?.name || cls;
    const next = [...savedKits.filter(k => k.name !== name.trim()), { name: name.trim().slice(0, 40), kit: encoded, cls: clsName }].slice(-20);
    setSavedKits(next);
    await putAccountData('kits', next);
  };
  const loadKit = (k: { kit: string }) => { window.location.href = `/kit-builder?kit=${encodeURIComponent(k.kit)}`; };
  const deleteKit = async (name: string) => {
    const next = savedKits.filter(k => k.name !== name);
    setSavedKits(next);
    await putAccountData('kits', next);
  };

  const clearKit = async () => {
    const payload = kitPayload();
    const dirty = Object.keys(kit).length > 0 || bag.length > 0 || pickedPerks.length > 0 || pickedSkills.length > 0 || pickedSpells.length > 0 || !!cls || !!skin;
    if (!dirty) return;
    const alreadySaved = savedKits.some(k => k.kit === payload);
    if (me && !alreadySaved && confirm('This kit has not been saved. Save it before clearing?')) await saveKit();
    if (!confirm('Clear the current kit?')) return;
    setCls(''); setSkin(''); setPickedPerks([]); setPickedSkills([]); setWheels([[], []]);
    setKit({}); setBag([]); setEditing(null); setDraft(null);
    setBagDraft({ archetype: '', rarity: '', qty: 1 });
  };

  // Publish the current build to the public kits list (rooms worker).
  const kitPayload = () => new URLSearchParams(window.location.search).get('kit') || '';
  // Current game patch title ("Hotfix #134"), cached for the session.
  const patchTitle = async (): Promise<string | null> => {
    try {
      const r = await fetch('/api/ddb/v2/patches/current?locale=en');
      const d = r.ok ? await r.json() : null;
      return d?.body?.title || null;
    } catch { return null; }
  };
  const kitMeta = () => ({
    payload: kitPayload(),
    cls: classes.find(c => c.id === cls)?.name || cls || null,
    skin: skins.find(s => s.id === skin)?.name || skin || null,
    gearScore,
    cost: totalCost,
  });
  // Compact stat snapshot stored with the published kit for preview cards.
  const kitVitals = () => JSON.stringify(statSections.map(s => ({ t: s.title, r: s.rows.map(r => ({ l: r.label, v: r.value })) })));
  const publishKit = async () => {
    setPubMsg('');
    const payload = kitPayload();
    if (!payload) { setPubMsg('Build a kit first — there is nothing to publish yet.'); return; }
    try {
      const body = JSON.stringify({ name: pubForm.name, description: pubForm.description, gamemode: pubForm.gamemode || null, tags: pubTags, patch: await patchTitle(), vitals: kitVitals(), ...kitMeta() });
      const r = editKitId
        ? await fetch(`/rooms/api/kits/${editKitId}`, { method: 'PUT', credentials: 'include', headers: { 'content-type': 'application/json' }, body })
        : await fetch('/rooms/api/kits', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || (editKitId ? 'Update failed.' : 'Publish failed.'));
      setPubMsg(editKitId ? 'Updated! Find it under Community Kits.' : 'Published! Find it under Community Kits.');
      setPubForm({ name: '', description: '', gamemode: '' });
      setPubTags([]); setTagInput('');
    } catch (x: any) { setPubMsg(x.message); }
  };

  const openPublish = async () => {
    setPubOpen(true);
    // Gamemode suggestions: presets plus whatever the community has used.
    try {
      const r = await fetch('/rooms/api/kits?page=1');
      const d = r.ok ? await r.json() : null;
      if (d?.gamemodes?.length) setGmOptions([...new Set([...['Normals', 'High Roller', 'Arena'], ...d.gamemodes])]);
    } catch { /* presets remain */ }
    if (tagSuggestions === null) {
      try {
        const r = await fetch('/rooms/api/kits/tags');
        const d = r.ok ? await r.json() : { tags: [] };
        setTagSuggestions(d.tags || []);
      } catch { setTagSuggestions([]); }
    }
  };
  const addTag = (t: string) => {
    const tag = t.trim().slice(0, 30);
    if (tag && !pubTags.some(x => x.toLowerCase() === tag.toLowerCase()) && pubTags.length < 8) setPubTags([...pubTags, tag]);
    setTagInput('');
  };
  const tagMatches = (tagSuggestions || []).filter(t => !pubTags.some(x => x.toLowerCase() === t.tag.toLowerCase()) && t.tag.toLowerCase().includes(tagInput.trim().toLowerCase()));

  const openSend = async () => {
    setSendOpen(true);
    if (friends === null) {
      try {
        const r = await fetch('/rooms/api/friends', { credentials: 'include' });
        const d = r.ok ? await r.json() : { friends: [] };
        setFriends(d.friends || []);
      } catch { setFriends([]); }
    }
  };
  const sendKitTo = async (f: any) => {
    try {
      const r = await fetch(`/rooms/api/friends/${f.id}/messages`, {
        method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kit: { name: pubForm.name || 'Shared kit', ...kitMeta() } })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Send failed.');
      setSendOpen(false);
      alert(`Kit sent to ${f.name}.`);
    } catch (x: any) { alert(x.message); }
  };

  const copyBuyList = async () => {
    const lines: string[] = [];
    for (const s of ALL_SLOTS) {
      const p = kit[s.key];
      if (!p) continue;
      const info = getCachedItem(p.itemId);
      const price = priceAt(p, 'instant');
      lines.push(`${info?.name || p.archetype} (${p.rarity}) — ${s.label} — ${price ? `${Math.round(price).toLocaleString()}g` : 'unpriced'}`);
    }
    for (const e of bag) {
      const info = getCachedItem(e.itemId);
      const price = priceAt(e, 'instant') * e.qty;
      lines.push(`${info?.name || e.archetype} (${e.rarity}) — backpack ×${e.qty} — ${price ? `${Math.round(price).toLocaleString()}g` : 'unpriced'}`);
    }
    if (!lines.length) return;
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setBuyCopied(true);
      setTimeout(() => setBuyCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };
  const totalCost = bagTier('instant') + kitTier('instant');
  const fairCost = bagTier('fair') + kitTier('fair');
  const patientCost = bagTier('patient') + kitTier('patient');
  const kitSize = Object.keys(kit).length;
  // Sum of each equipped item's gear_score from the API (the game's own total may weight things differently)
  const gearScore = Object.values(kit).reduce((n, p) => n + (getCachedItem(p.itemId)?.gear_score ?? 0), 0);

  return (
    <div className="min-h-screen p-3 sm:p-8 relative" style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <div className="max-w-[1400px] mx-auto relative z-10">
        <Header />
        <header className="mb-8 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Kit Builder</h1>
          <p className="text-[#d4b45f] italic" style={{textShadow: '1px 1px 4px rgba(0,0,0,0.8)'}}>Assemble a loadout — price it on the live market</p>
          <button
            onClick={() => {
              navigator.clipboard.writeText(window.location.href);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="mt-3 px-4 py-1.5 rounded border border-[#d4b45f]/40 bg-[#d4b45f]/10 text-[#d4b45f] text-sm font-bold hover:bg-[#d4b45f]/20 transition-colors"
          >
            {copied ? 'Copied!' : 'Copy Kit URL'}
          </button>
          <button
            onClick={() => {
              const enc = new URLSearchParams(window.location.search).get('kit');
              if (enc) window.location.href = `/sim?kit=${encodeURIComponent(enc)}`;
            }}
            className="mt-3 ml-2 px-4 py-1.5 rounded border border-[#8f9cf5]/40 bg-[#8f9cf5]/10 text-[#b9c2ff] text-sm font-bold hover:bg-[#8f9cf5]/20 transition-colors"
          >
            Simulate
          </button>
          {me && (
            <button
              onClick={saveKit}
              className="mt-3 ml-2 px-4 py-1.5 rounded border border-[#d4b45f]/40 bg-[#d4b45f]/10 text-[#d4b45f] text-sm font-bold hover:bg-[#d4b45f]/20 transition-colors"
            >
              Save kit
            </button>
          )}
          <button
            onClick={clearKit}
            className="mt-3 ml-2 px-4 py-1.5 rounded border border-red-400/40 bg-red-400/10 text-red-300 text-sm font-bold hover:bg-red-400/20 transition-colors"
          >
            Clear kit
          </button>
          {me && (
            <>
              <button onClick={openPublish} className="mt-3 ml-2 px-4 py-1.5 rounded border border-green-400/40 bg-green-400/10 text-green-300 text-sm font-bold hover:bg-green-400/20 transition-colors">{editKitId ? 'Update kit' : 'Publish kit'}</button>
              <button onClick={openSend} className="mt-3 ml-2 px-4 py-1.5 rounded border border-[#d4b45f]/40 bg-[#d4b45f]/10 text-[#d4b45f] text-sm font-bold hover:bg-[#d4b45f]/20 transition-colors">Send to friend</button>
            </>
          )}
          {me && savedKits.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <span className="text-white/40 text-xs">Saved kits:</span>
              {savedKits.map(k => (
                <span key={k.name} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-[#e6c65a]/25 text-[#e6c65a] text-xs font-semibold">
                  <button onClick={() => loadKit(k)} className="hover:text-white transition-colors" title={k.cls}>{k.name}</button>
                  <button onClick={() => deleteKit(k.name)} className="text-white/40 hover:text-red-400" title="Delete">×</button>
                </span>
              ))}
            </div>
          )}
        </header>

        {/* Publish kit modal */}
        {pubOpen && (
          <div className="fixed inset-0 z-[9998] bg-black/70 flex items-center justify-center p-4" onClick={() => setPubOpen(false)}>
            <div className="bb-panel rounded-xl p-5 w-full max-w-md" onClick={e => e.stopPropagation()}>
              <h3 className="text-[#f3ecd0] font-bold text-lg mb-3" style={{ fontFamily: "Cinzel, serif" }}>{editKitId ? 'Update kit' : 'Publish kit'}</h3>
              <p className="text-white/50 text-xs mb-3">Class, gear score ({gearScore}) and cost ({totalCost.toLocaleString()}g) are filled in automatically.</p>
              <div className="space-y-3">
                <input value={pubForm.name} onChange={e => setPubForm(f => ({ ...f, name: e.target.value }))} maxLength={60} placeholder="Kit name" className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded text-sm text-white" />
                <textarea value={pubForm.description} onChange={e => setPubForm(f => ({ ...f, description: e.target.value }))} maxLength={500} rows={3} placeholder="Description (optional)" className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded text-sm text-white" />
                <div>
                  <p className="text-white/50 text-xs mb-1">Gamemode (optional)</p>
                  <input value={pubForm.gamemode} onChange={e => setPubForm(f => ({ ...f, gamemode: e.target.value }))} maxLength={30} list="gm-options" placeholder="e.g. Normals, High Roller, Arena" className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded text-sm text-white" />
                  <datalist id="gm-options">{gmOptions.map(g => <option key={g} value={g} />)}</datalist>
                </div>
                <div>
                  <p className="text-white/50 text-xs mb-1.5">Tags (optional — up to 8)</p>
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {pubTags.map(t => (
                      <span key={t} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-400/15 border border-green-400/40 text-green-300 text-xs font-semibold">
                        {t}<button type="button" onClick={() => setPubTags(pubTags.filter(x => x !== t))} aria-label={`Remove tag ${t}`} className="text-green-300/60 hover:text-red-300">×</button>
                      </span>
                    ))}
                  </div>
                  <input
                    value={tagInput}
                    onChange={e => setTagInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (tagInput.trim()) addTag(tagInput); } if (e.key === 'Backspace' && !tagInput && pubTags.length) setPubTags(pubTags.slice(0, -1)); }}
                    maxLength={30} placeholder="Type to search tags…" className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded text-sm text-white"
                  />
                  {tagInput.trim() && tagMatches.length > 0 && (
                    <div className="mt-1 rounded-lg border border-white/15 bg-[#0a1610] max-h-36 overflow-y-auto">
                      {tagMatches.slice(0, 8).map(t => (
                        <button key={t.tag} type="button" onMouseDown={e => { e.preventDefault(); addTag(t.tag); }} className="w-full flex items-center justify-between px-3 py-1.5 text-left text-sm text-white/85 hover:bg-white/5">
                          <span>{t.tag}</span><span className="text-white/35 text-xs">{t.count} kit{t.count === 1 ? '' : 's'}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {pubMsg && <p className="text-green-300 text-xs">{pubMsg}</p>}
                <div className="flex gap-2 justify-end">
                  <button onClick={() => setPubOpen(false)} className="px-4 py-1.5 rounded border border-white/20 text-white/70 text-sm">Cancel</button>
                  <button onClick={publishKit} className="px-4 py-1.5 rounded bg-green-500/20 border border-green-400/50 text-green-300 text-sm font-bold">{editKitId ? 'Update' : 'Publish'}</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Send to friend modal */}
        {sendOpen && (
          <div className="fixed inset-0 z-[9998] bg-black/70 flex items-center justify-center p-4" onClick={() => setSendOpen(false)}>
            <div className="bb-panel rounded-xl p-5 w-full max-w-sm" onClick={e => e.stopPropagation()}>
              <h3 className="text-[#f3ecd0] font-bold text-lg mb-3" style={{ fontFamily: "Cinzel, serif" }}>Send kit to a friend</h3>
              {friends === null ? <Loader /> : friends.length === 0 ? (
                <p className="text-white/50 text-sm">No friends yet — <a className="text-[#e6c65a] underline" href="/rooms/friends">add some on the Friends page</a>.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {friends.map(f => (
                    <button key={f.id} onClick={() => sendKitTo(f)} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg bg-white/5 border border-white/10 hover:border-[#e6c65a]/40 text-left">
                      {f.avatar ? <img src={f.avatar} className="w-7 h-7 rounded-full object-cover" alt="" /> : <span className="w-7 h-7 rounded-full bg-[#1b3326] text-[#e6c65a] flex items-center justify-center text-xs font-bold">{(f.name || '?').charAt(0)}</span>}
                      <span className="text-white/90 text-sm font-semibold">{f.name}{f.verified ? <span className="text-green-400 text-xs ml-1">✓</span> : null}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex justify-end mt-3"><button onClick={() => setSendOpen(false)} className="px-4 py-1.5 rounded border border-white/20 text-white/70 text-sm">Close</button></div>
            </div>
          </div>
        )}

        {/* Book: left page = class, perks, skills, spells; right page = gear */}
        <div className="bb-panel rounded-2xl shadow-[0_8px_40px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.05)] grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] overflow-hidden">
        <div className="p-3 sm:p-5 space-y-5 border-b lg:border-b-0 lg:border-r border-[#e6c65a]/20">
        {/* Class + Skin selectors */}
        <div>
          <div className="mb-4">
            <h3 className="text-[#f3ecd0] font-bold mb-2 text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Class</h3>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {classes.map(c => (
                <button key={c.id} onClick={() => { setCls(cls === c.id ? '' : c.id); setSkin(''); setPickedPerks([]); setPickedSkills([]); setWheels([[], []]); }}
                  className={`flex flex-col items-center gap-1 px-2 py-2.5 rounded-lg border text-xs font-bold transition-all ${cls === c.id ? 'bg-[#e6c65a]/15 border-[#e6c65a] text-[#f3d77a] shadow-[0_0_14px_rgba(230,198,90,0.25)]' : 'bg-[#07110c]/70 border-white/10 text-white/70 hover:border-[#e6c65a]/40 hover:text-white'}`}
                  title={c.flavor}
                >
                  {c.icon_url && <img src={c.icon_url} className="w-8 h-8 object-contain" alt="" />}
                  {c.name}
                </button>
              ))}
            </div>
          </div>
          {/* Character skin selector — only shows when a class is selected */}
          {selectedClass && (
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <h3 className="text-[#f3ecd0] font-bold text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Race / Skin</h3>
              <SearchDropdown
                label="Human (class default)"
                width="w-64"
                options={[{ value: '', label: 'Human (class default)' }, ...skins.map(s => ({ value: s.id, label: s.name }))]}
                value={skin}
                onChange={v => setSkin(v)}
              />
              {skin && (
                <span className="text-white/40 text-xs italic">
                  Selected skin may modify stats
                </span>
              )}
            </div>
          )}
          {removedNote && (
            <div className="mb-4 flex items-start gap-3 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-amber-200 text-xs">
              <span className="flex-1">{removedNote}</span>
              <button onClick={() => setRemovedNote('')} className="text-amber-200/60 hover:text-amber-100 leading-none text-base" aria-label="Dismiss">×</button>
            </div>
          )}
          {/* Perks — up to 4, filtered to the selected class */}
          {selectedClass && (
            <div className="mt-4 pt-4 border-t border-white/10">
              <div className="flex items-center gap-3 mb-2">
                <h3 className="text-[#f3ecd0] font-bold text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Perks</h3>
                <span className="text-white/40 text-xs">{pickedPerks.length}/4 · perk bonuses count as always-on, even ones that only trigger under conditions in-game</span>
              </div>
              <div className="flex gap-3 my-3">
                {[0, 1, 2, 3].map(i => {
                  const pk = perks.find(p => p.id === pickedPerks[i]);
                  return (
                    <SlotTile key={i} color="#4ade80" empty={!pk} icon={pk?.icon_url} label={pk ? `${pk.name} (click to remove)` : 'Empty perk slot'}
                      onClick={() => pk && setPickedPerks(prev => prev.filter(id => id !== pk.id))}
                      onEnter={e => pk && showInfo(e, { title: pk.name, sub: 'Perk', desc: pk.description, color: '#4ade80' })} onLeave={hideInfo} />
                  );
                })}
              </div>
              <Drawer title="Choose perks" hint={`${classPerks.length} for ${selectedClass.name}`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {classPerks.map(p => {
                      const picked = pickedPerks.includes(p.id);
                      return (
                        <button key={p.id}
                          onClick={() => setPickedPerks(prev => picked ? prev.filter(id => id !== p.id) : prev.length < 4 ? [...prev, p.id] : prev)}
                          className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-bold text-left transition-colors ${picked ? 'bg-green-500/20 border-green-400/60 text-green-300' : pickedPerks.length >= 4 ? 'bg-white/5 border-white/10 text-white/30 cursor-not-allowed' : 'bg-white/5 border-white/20 text-white/70 hover:bg-white/10'}`}
                          onMouseEnter={e => showInfo(e, { title: p.name, sub: 'Perk', desc: p.description, color: '#4ade80' })} onMouseLeave={hideInfo}
                        >
                          {p.icon_url && <img src={p.icon_url} className="w-7 h-7 object-contain shrink-0" alt="" />}
                          {p.name}
                        </button>
                      );
                    })}
                </div>
              </Drawer>
            </div>
          )}
        </div>

        {/* Skills + spells */}
        {selectedClass && (classSkills.length > 0 || classSpells.length > 0) && (
          <div className="pt-5 border-t border-[#e6c65a]/20">
            {classSkills.length > 0 && (
              <div>
                <div className="flex items-center gap-3 mb-2">
                  <h3 className="text-[#f3ecd0] font-bold text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Skills</h3>
                  <span className="text-white/40 text-xs">{pickedSkills.length}/{MAX_SKILLS}</span>
                </div>
                <div className="flex gap-3 mb-3">
                  {Array.from({ length: MAX_SKILLS }).map((_, i) => {
                    const sk = classSkills.find((x: any) => x.id === pickedSkills[i]);
                    return (
                      <SlotTile key={i} color="#38bdf8" empty={!sk} icon={sk?.icon_url} label={sk ? `${sk.name} (click to remove)` : 'Empty skill slot'}
                        onClick={() => sk && setPickedSkills(prev => prev.filter(id => id !== sk.id))}
                        onEnter={e => sk && showInfo(e, { title: sk.name, sub: 'Skill', desc: sk.description, color: '#38bdf8' })} onLeave={hideInfo} />
                    );
                  })}
                </div>
                <Drawer title="Choose skills" hint={`${classSkills.length} for ${selectedClass.name}`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {classSkills.map((sk: any) => {
                    const picked = pickedSkills.includes(sk.id);
                    const full = pickedSkills.length >= MAX_SKILLS;
                    return (
                      <button key={sk.id}
                        onClick={() => setPickedSkills(prev => picked ? prev.filter(id => id !== sk.id) : prev.length < MAX_SKILLS ? [...prev, sk.id] : prev)}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-bold text-left transition-colors ${picked ? 'bg-sky-500/20 border-sky-400/60 text-sky-300' : !picked && full ? 'bg-white/5 border-white/10 text-white/30 cursor-not-allowed' : 'bg-white/5 border-white/20 text-white/70 hover:bg-white/10'}`}
                        onMouseEnter={e => showInfo(e, { title: sk.name, sub: 'Skill', desc: sk.description, color: '#38bdf8' })} onMouseLeave={hideInfo}
                      >
                        {sk.icon_url && <img src={sk.icon_url} className="w-7 h-7 object-contain shrink-0" alt="" />}
                        {sk.name}
                      </button>
                    );
                  })}
                </div>
                </Drawer>
              </div>
            )}
            {classSpells.length > 0 && (
              <div className={classSkills.length > 0 ? 'mt-4 pt-4 border-t border-white/10' : ''}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
                  <h3 className="text-[#f3ecd0] font-bold text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Spells</h3>
                  <span className="text-white/40 text-xs">
                    memory {memoryUsed}{memoryCapacity ? ` / ${memoryCapacity}` : ''} · each spell costs its tier, shared by both wheels
                  </span>
                  {memoryCapacity > 0 && memoryUsed > memoryCapacity && <span className="text-red-400 text-xs font-bold">over capacity</span>}
                </div>
                <MemoryBar capacity={memoryCapacity} spells={pickedSpells.map(spellById).filter(Boolean).map((sp: any) => ({ name: sp.name, tier: sp.tier ?? 0, type: sp.source_type }))} />
                <div className={`grid grid-cols-1 gap-3 mt-3 ${wheelCount > 1 ? 'sm:grid-cols-2' : ''}`}>
                  {Array.from({ length: wheelCount }).map((_, wi) => {
                    const w = wi as 0 | 1;
                    const memSk = memSkills[w];
                    const active = !memSk || pickedSkills.includes(memSk.id);
                    const roman = w === 0 ? 'I' : 'II';
                    const onWheel = wheels[w].map(spellById).filter(Boolean) as any[];
                    const wheelFull = wheels[w].length >= MAX_WHEEL_SPELLS;
                    return (
                      <div key={w} className={`rounded-lg border p-2.5 ${active ? 'border-[#e6c65a]/25 bg-[#07110c]/40' : 'border-white/10 bg-white/[0.02]'}`}>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <p className="text-[#f3dc8a] text-xs font-bold uppercase tracking-wider">Wheel {roman}{memSk ? ` · ${memSk.name}` : ''}</p>
                          {memSk && (active
                            ? <span className="text-[10px] text-green-300/80">equipped</span>
                            : pickedSkills.length < MAX_SKILLS
                              ? <button onClick={() => setPickedSkills(prev => [...prev, memSk.id])} className="text-[10px] font-bold text-[#e6c65a] underline hover:text-[#f3dc8a]">Equip skill</button>
                              : <span className="text-[10px] text-amber-300/80">skill not equipped</span>)}
                        </div>
                        {!active && <p className="text-amber-200/70 text-[11px] mb-1">Equip {memSk?.name} as a skill to use this wheel in game.</p>}
                        <div className={active ? '' : 'opacity-50'}>
                          <WheelRing label={roman} count={onWheel.length}>
                            {onWheel.map((sp: any) => (
                              <SlotTile key={sp.id} size={onWheel.length > 8 ? 32 : 38} color={spellColor(sp.source_type)} icon={sp.icon_url} label={`${sp.name} (click to remove)`}
                                onClick={() => toggleWheelSpell(w, sp.id)}
                                onEnter={e => showInfo(e, { title: sp.name, sub: `Wheel ${roman} · ${sp.source_type ? sp.source_type[0].toUpperCase() + sp.source_type.slice(1) + ' · ' : ''}Tier ${sp.tier ?? '?'}`, desc: sp.description, color: spellColor(sp.source_type) })} onLeave={hideInfo} />
                            ))}
                          </WheelRing>
                        </div>
                        {wheels[w].length > MAX_WHEEL_SPELLS && <p className="text-red-400 text-[11px] mt-1">This wheel holds {wheels[w].length} spells. A wheel takes {MAX_WHEEL_SPELLS} at most, so remove {wheels[w].length - MAX_WHEEL_SPELLS}.</p>}
                        <Drawer title={`Add spells to wheel ${roman}`} hint={`${wheels[w].length}/${MAX_WHEEL_SPELLS}`}>
                          {wheelFull && <p className="text-white/45 text-[11px] px-1 pb-1.5">Wheel {roman} is full. Tap a spell on it to take it off first.</p>}
                          <div className="grid grid-cols-1 gap-1.5">
                            {classSpells.map((sp: any) => {
                              const here = wheels[w].includes(sp.id);
                              const other = !here && wheels[w === 0 ? 1 : 0].includes(sp.id);
                              const blocked = !here && wheelFull;
                              return (
                                <button key={sp.id} onClick={() => toggleWheelSpell(w, sp.id)} aria-disabled={blocked}
                                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-bold text-left transition-colors ${here ? '' : blocked ? 'bg-white/5 border-white/10 text-white/30 cursor-not-allowed' : 'bg-white/5 border-white/20 text-white/70 hover:bg-white/10'}`}
                                  onMouseEnter={e => showInfo(e, { title: sp.name, sub: `${sp.source_type ? sp.source_type[0].toUpperCase() + sp.source_type.slice(1) + ' · ' : ''}Tier ${sp.tier ?? '?'}`, desc: sp.description, color: spellColor(sp.source_type) })} onMouseLeave={hideInfo}
                                  style={here ? { borderColor: `${spellColor(sp.source_type)}99`, background: `${spellColor(sp.source_type)}22`, color: spellColor(sp.source_type) } : undefined}
                                >
                                  {sp.icon_url && <img src={sp.icon_url} className="w-6 h-6 object-contain shrink-0" alt="" />}
                                  <span className="truncate min-w-0">{sp.name}</span>
                                  <span className="ml-auto shrink-0 text-white/40 font-normal">{other ? `on wheel ${w === 0 ? 'II' : 'I'} · ` : ''}{sp.tier != null ? `T${sp.tier}` : ''}</span>
                                </button>
                              );
                            })}
                          </div>
                        </Drawer>
                      </div>
                    );
                  })}
                </div>
                {recipes.length > 0 && (
                  <div className="mt-3">
                    <p className="text-[#f3dc8a] text-xs font-bold uppercase tracking-wider mb-1">Merged spells</p>
                    <p className="text-white/45 text-[11px] mb-2">Merged spells can&apos;t be picked. You get one when its two base spells sit on different wheels.</p>
                    <div className="flex flex-wrap gap-2 mb-2">
                      {mergesReady.length === 0 && <SlotTile color="#a78bfa" empty label="No merged spell yet" size={42} />}
                      {mergesReady.map(r => {
                        const sp = spellById(r.id);
                        const names = r.from.map(id => spellById(id)?.name || id).join(' + ');
                        return sp ? (
                          <SlotTile key={r.id} size={42} color={spellColor(sp.source_type)} icon={sp.icon_url} label={`${sp.name}, merged from ${names}`}
                            onEnter={e => showInfo(e, { title: sp.name, sub: `Merged from ${names}`, desc: sp.description, color: spellColor(sp.source_type) })} onLeave={hideInfo} />
                        ) : null;
                      })}
                    </div>
                    {mergesBlocked.map(r => (
                      <p key={r.id} className="text-amber-200/75 text-[11px]">
                        {r.from.map(id => spellById(id)?.name || id).join(' and ')} are on the same wheel, so {spellById(r.id)?.name || 'their merge'} won&apos;t form. Move one to the other wheel.
                      </p>
                    ))}
                    <div className="mt-2">
                      <Drawer title="All merges" hint={`${mergesReady.length} of ${recipes.length} ready`}>
                        <div className="grid grid-cols-1 gap-1">
                          {recipes.map(r => {
                            const sp = spellById(r.id);
                            const ready = mergesReady.includes(r);
                            return (
                              <div key={r.id} className={`flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md ${ready ? 'bg-[#e6c65a]/10 text-[#f3dc8a]' : 'text-white/55'}`}>
                                {r.from.map((id, i) => (
                                  <React.Fragment key={id}>
                                    {i > 0 && <span className="text-white/30">+</span>}
                                    {spellById(id)?.icon_url && <img src={spellById(id).icon_url} alt="" className="w-5 h-5 object-contain" />}
                                    <span>{spellById(id)?.name || id}</span>
                                  </React.Fragment>
                                ))}
                                <span className="text-white/30">=</span>
                                {sp?.icon_url && <img src={sp.icon_url} alt="" className="w-5 h-5 object-contain" />}
                                <span className="font-bold">{sp?.name || r.id}</span>
                              </div>
                            );
                          })}
                        </div>
                      </Drawer>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        </div>{/* /left page */}
          {/* Gear + stats */}
          <div className="flex flex-col xl:flex-row min-w-0">
          <div className="p-3 sm:p-5 flex-1 min-w-0">
            {/* Slot editor — shown above gear when editing */}
            {editing && draft && (
              <div className="mb-4 pb-4 border-b border-white/10">
                <p className="text-white font-bold text-sm mb-2">{ALL_SLOTS.find(s => s.key === editing)?.label}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <SearchDropdown
                    label="Select item..." width="w-64"
                    options={itemOptions
                      .filter(o => {
                        const slotDef = ALL_SLOTS.find(s => s.key === editing)!;
                        if (!o.slot || !slotDef.slots.includes(o.slot)) return false;
                        if (!classCanUse(o.reqClass, cls)) return false;
                        return true;
                      })
                      .map(o => ({ value: o.value, label: o.label }))}
                    value={draft.archetype}
                    onChange={v => setDraft(d => d ? { ...d, archetype: v, rarity: '', rolls: [], availAttrs: [], numSecondary: 0 } : d)}
                  />
                  <SearchDropdown
                    label="Rarity..." width="w-40"
                    options={(itemOptions.find(o => o.value === draft.archetype)?.rarities || []).map(r => ({ value: r, label: r }))}
                    value={draft.rarity}
                    onChange={v => setDraft(d => d ? { ...d, rarity: v } : d)}
                  />
                  <button onClick={savePiece} disabled={!draft.archetype || !draft.rarity || saving} className="px-4 py-2 bg-yellow-500/20 border border-yellow-400/60 rounded text-sm text-yellow-300 font-bold hover:bg-yellow-500/30 disabled:opacity-30">
                    {saving ? 'Pricing...' : 'Equip'}
                  </button>
                  {kit[editing] && <button onClick={() => { removePiece(editing); setEditing(null); }} className="px-4 py-2 bg-white/10 border border-white/20 rounded text-sm text-white font-bold hover:bg-white/20">Unequip</button>}
                  <button onClick={() => setEditing(null)} className="px-3 py-2 bg-white/10 border border-white/20 rounded text-sm text-white/60 hover:bg-white/20">Cancel</button>
                </div>
                {draft.archetype && draft.rarity && draft.numSecondary === 0 && (
                  <p className="text-white/40 text-xs italic mt-3 capitalize">{draft.rarity} items can't roll secondary attributes</p>
                )}
                {draft.numSecondary > 0 && draft.availAttrs.length > 0 && (
                  <div className="flex flex-wrap items-end gap-3 mt-3">
                    {Array.from({ length: draft.numSecondary }).map((_, slot) => (
                      <div key={slot} className="flex items-center gap-2">
                        <SearchDropdown
                          label={`Secondary ${slot + 1}`} width="w-64"
                          options={draft.availAttrs
                            .filter((a: any) => !draft.rolls.some((r: any, i: number) => i !== slot && r?.attribute_id === a.attribute_id))
                            .map((a: any) => ({ value: a.attribute_id, label: `${a.label} (${a.minimum}-${a.maximum}${a.percentage ? '%' : ''})` }))}
                          value={draft.rolls[slot]?.attribute_id || ''}
                          onChange={v => {
                            const attr = draft.availAttrs.find((a: any) => a.attribute_id === v);
                            setDraft(d => { if (!d) return d; const next = [...d.rolls]; next[slot] = { attribute_id: v, label: attr?.label || '', value: next[slot]?.value ?? NaN }; return { ...d, rolls: next }; });
                          }}
                        />
                        {draft.rolls[slot]?.attribute_id && (
                          <input type="number" step="any" value={isNaN(draft.rolls[slot]?.value) ? '' : draft.rolls[slot].value}
                            onChange={e => setDraft(d => { if (!d) return d; const next = [...d.rolls]; next[slot] = { ...next[slot], value: e.target.value === '' ? NaN : parseFloat(e.target.value) }; return { ...d, rolls: next }; })}
                            placeholder="Value" className="w-20 px-2 py-2 bg-white/10 border border-white/20 rounded text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/40" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <h3 className="text-[#f3ecd0] font-bold mb-3 text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Gear <span className="text-white/40 font-normal text-xs">click a slot to equip</span></h3>
            {loadingItems ? <Loader /> : itemOptions.length === 0 ? (
              <p className="text-white/40 italic text-sm">Couldn&apos;t load the item list right now. Reload the page to try again.</p>
            ) : (
              <div>
                {(() => {
                  const slotDef = (key: string) => ALL_SLOTS.find(x => x.key === key)!;
                  const tile = (key: string) => {
                    const s = slotDef(key);
                    const piece = kit[key];
                    const info = piece ? getCachedItem(piece.itemId) : null;
                    const occupied = OFF_HAND_OF[key] && offHandOccupied(key);
                    const hex = piece ? RARITY_HEX[piece.rarity] || '#d4b45f' : undefined;
                    return (
                      <div key={key} className="group relative w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] shrink-0">
                        <button
                          onClick={() => !occupied && openSlot(key)}
                          disabled={!!occupied}
                          onMouseEnter={e => { if (piece && !isScrolling()) { const r = e.currentTarget.getBoundingClientRect(); setTip({ x: r.left + r.width / 2 - 120, y: r.top, piece }); } }}
                          onMouseLeave={() => setTip(null)}
                          aria-label={s.label}
                          title={s.label}
                          className={`w-full h-full rounded-md border flex items-center justify-center transition-all ${occupied ? 'bg-black/20 border-white/5 opacity-50 cursor-not-allowed' : piece ? 'bg-gradient-to-b from-[#1b2b21] to-[#0c1710] hover:brightness-125' : 'bg-[#07110c]/80 border-[#e6c65a]/15 hover:border-[#e6c65a]/50 hover:bg-[#0c1710]'}`}
                          style={piece ? { borderColor: hex, boxShadow: `0 0 10px ${hex}44, inset 0 0 12px ${hex}22` } : undefined}
                        >
                          {occupied ? (
                            <span className="text-white/30 text-xs italic">2H</span>
                          ) : piece ? (
                            info?.icon_url ? <img src={info.icon_url} className="w-[88%] h-[88%] object-contain" alt="" /> : <span className="w-8 h-8 rounded bg-white/5" />
                          ) : (
                            <SlotGlyph kind={s.slots[0]} className="w-8 h-8 text-white/20 group-hover:text-[#e6c65a]/60 transition-colors" />
                          )}
                        </button>
                        {piece && !occupied && (
                          <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1 pb-0.5 bg-black/70 rounded-b-md opacity-0 group-hover:opacity-100 transition-opacity">
                            <Link href={shopUrl(piece)} className="text-sky-300 text-[9px] font-bold hover:text-sky-200" title="Open in Item Check">BUY</Link>
                            <button onClick={() => watchPiece(piece)} className="text-[#d4b45f] text-[9px] font-bold hover:text-yellow-200" title="Add to Watchlist">WATCH</button>
                          </div>
                        )}
                      </div>
                    );
                  };
                  const label = (t: string) => <p className="text-[#d4b45f]/70 text-[10px] font-bold uppercase tracking-[0.18em] mb-2">{t}</p>;
                  return (
                    <>
                      {/* Paper doll: armor left, class portrait centre, jewelry + cloak right */}
                      <div className="flex items-start justify-center gap-3 sm:gap-5">
                        <div className="flex flex-col gap-2">{['head', 'chest', 'hands', 'legs', 'feet'].map(tile)}</div>
                        <div className={`flex flex-col items-center justify-center self-stretch rounded-lg border border-[#e6c65a]/10 bg-gradient-to-b from-[#0c1710] to-[#07110c] px-2 text-center overflow-hidden ${(skinModelUrl || (!viewerFailed && cls)) ? 'min-w-[150px] sm:min-w-[230px]' : 'min-w-[88px] sm:min-w-[130px]'}`}>
                          {!viewerFailed && cls ? (
                            <CharacterViewer
                              classKey={cls}
                              skinId={skin}
                              gear={Object.fromEntries(['head', 'chest', 'hands', 'legs', 'feet', 'back'].filter(k => kit[k]).map(k => [k, kit[k].itemId]))}
                              height={360}
                              onFail={() => setViewerFailed(true)}
                            />
                          ) : skinModelUrl ? (
                            React.createElement('model-viewer', {
                              key: skinModelUrl,
                              src: skinModelUrl,
                              poster: pickedSkin?.icon_url || undefined,
                              alt: `${pickedSkin?.name} 3D model`,
                              'camera-controls': '',
                              'auto-rotate': '',
                              'shadow-intensity': '1',
                              'interaction-prompt': 'none',
                              style: { width: '100%', height: '100%', minHeight: 300, background: 'transparent', '--poster-color': 'transparent' } as React.CSSProperties,
                            })
                          ) : pickedSkin?.icon_url ? (
                            <img src={pickedSkin.icon_url} className="w-24 h-24 sm:w-36 sm:h-36 object-contain" alt="" />
                          ) : selectedClass?.icon_url ? (
                            <img src={selectedClass.icon_url} className="w-14 h-14 sm:w-20 sm:h-20 object-contain opacity-80" alt="" />
                          ) : (
                            <span className="text-white/15 text-5xl" style={{ fontFamily: 'Cinzel, serif' }}>?</span>
                          )}
                          <p className="mt-2 text-[#f3ecd0] text-sm font-bold" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>{selectedClass?.name || 'No class'}</p>
                          {pickedSkin && <p className="text-[#d4b45f]/80 text-[11px]">{pickedSkin.name}{(skinModelUrl || (!viewerFailed && cls)) ? ' · drag to rotate' : ''}</p>}
                          {gearScore > 0 && <p className="text-[#d4b45f] text-[11px] mt-1 mb-2">Gear score {gearScore}</p>}
                        </div>
                        <div className="flex flex-col gap-2">{['back', 'amulet', 'ring1', 'ring2'].map(tile)}</div>
                      </div>

                      <div className="mt-5">
                        {label('Weapons')}
                        <div className="flex flex-wrap gap-x-5 gap-y-2">
                          <div className="flex gap-2">{['w1main', 'w1off'].map(tile)}</div>
                          <div className="flex gap-2">{['w2main', 'w2off'].map(tile)}</div>
                        </div>
                      </div>

                      <div className="mt-5">
                        {label('Utility')}
                        <div className="flex flex-wrap gap-x-5 gap-y-2">
                          <div className="flex gap-2">{['u3a', 'u3b', 'u3c'].map(tile)}</div>
                          <div className="flex gap-2">{['u4a', 'u4b', 'u4c'].map(tile)}</div>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            {/* Backpack */}
            <div className="mt-6 pt-5 border-t border-[#e6c65a]/20">
              <div className="flex items-baseline gap-3 mb-3">
                <h3 className="text-[#f3ecd0] font-bold text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Backpack</h3>
                <span className="text-white/40 text-xs">{bagLayout.usedCells}/{BAG_COLS * BAG_ROWS} cells</span>
                {bagLayout.overflow > 0 && <span className="text-red-400 text-xs font-bold">{bagLayout.overflow} stack{bagLayout.overflow > 1 ? 's' : ''} don&apos;t fit</span>}
              </div>
              <div className="overflow-x-auto pb-1">
                {/* Full size on wider screens; shrinks to fit a phone instead of scrolling sideways */}
                <div className="relative border border-white/15 bg-[#07110c]" style={{ width: '100%', maxWidth: BAG_COLS * BAG_CELL, aspectRatio: `${BAG_COLS} / ${BAG_ROWS}` }}>
                  <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${BAG_COLS}, 1fr)`, gridTemplateRows: `repeat(${BAG_ROWS}, 1fr)` }}>
                    {Array.from({ length: BAG_COLS * BAG_ROWS }).map((_, i) => <div key={i} className="border border-white/5" />)}
                  </div>
                  {bagLayout.placed.map((pl, i) => {
                    const info = getCachedItem(pl.entry.itemId);
                    return (
                      <div key={i} className="absolute border border-[#e6c65a]/40 bg-[#14231a] flex items-center justify-center overflow-hidden"
                        style={{ left: `${(pl.c / BAG_COLS) * 100}%`, top: `${(pl.r / BAG_ROWS) * 100}%`, width: `${(pl.w / BAG_COLS) * 100}%`, height: `${(pl.h / BAG_ROWS) * 100}%` }}
                        title={`${info?.name || pl.entry.archetype.replace(/^id\.item\./, '').replace(/_/g, ' ')} x${pl.entry.qty}`}>
                        {info?.icon_url && <img src={info.icon_url} className="max-w-full max-h-full object-contain" alt="" />}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 mt-3">
                <SearchDropdown
                  label="Add an item..." width="w-56"
                  options={itemOptions.map(o => ({ value: o.value, label: o.label }))}
                  value={bagDraft.archetype}
                  onChange={v => setBagDraft(d => ({ ...d, archetype: v, rarity: '' }))}
                />
                <SearchDropdown
                  label="Rarity..." width="w-36"
                  options={(itemOptions.find(o => o.value === bagDraft.archetype)?.rarities || []).map(r => ({ value: r, label: r }))}
                  value={bagDraft.rarity}
                  onChange={v => setBagDraft(d => ({ ...d, rarity: v }))}
                />
                <input type="number" min={1} value={bagDraft.qty} onChange={e => setBagDraft(d => ({ ...d, qty: parseInt(e.target.value) || 1 }))}
                  aria-label="Quantity" className="w-16 px-2 py-2 bg-white/10 border border-white/20 rounded text-sm text-white focus:outline-none focus:border-white/40" />
                <button onClick={addToBag} disabled={!bagDraft.archetype || !bagDraft.rarity || bagAdding}
                  className="px-4 py-2 bg-yellow-500/20 border border-yellow-400/60 rounded text-sm text-yellow-300 font-bold hover:bg-yellow-500/30 disabled:opacity-30">
                  {bagAdding ? 'Pricing...' : 'Add'}
                </button>
              </div>
              {bag.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  {bag.map(e => {
                    const info = getCachedItem(e.itemId);
                    return (
                      <div key={e.itemId} className="flex items-center gap-2 bg-white/5 border border-white/10 rounded px-2 py-1">
                        {info?.icon_url && <img src={info.icon_url} className="w-6 h-6 object-contain" alt="" />}
                        <span className={`text-xs font-bold capitalize flex-1 truncate ${RARITY_COLORS[e.rarity] || 'text-white'}`}>{info?.name || e.archetype.replace(/^id\.item\./, '').replace(/_/g, ' ')}</span>
                        <input type="number" min={1} value={e.qty} aria-label="Quantity"
                          onChange={ev => { const q = Math.max(1, parseInt(ev.target.value) || 1); setBag(b => b.map(x => (x.itemId === e.itemId ? { ...x, qty: q } : x))); }}
                          className="w-14 px-1 py-0.5 bg-white/10 border border-white/20 rounded text-xs text-white focus:outline-none" />
                        <button onClick={() => setBag(b => b.filter(x => x.itemId !== e.itemId))} className="text-white/30 hover:text-red-400 text-lg leading-none" title="Remove">×</button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <aside className="xl:w-72 2xl:w-80 shrink-0 p-3 sm:p-5 border-t xl:border-t-0 xl:border-l border-[#e6c65a]/20">
            <div className="xl:sticky xl:top-4">
            <h3 className="text-[#f3ecd0] font-bold mb-3 text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Stats {selectedClass && <span className="text-white/40 font-normal text-xs">incl. {selectedClass.name} base</span>}</h3>
                {!selectedClass && kitSize === 0 ? (
                  <p className="text-white/40 italic text-sm">Pick a class and equip pieces</p>
                ) : (
                  <div className="space-y-5 xl:max-h-[calc(100vh-8rem)] max-h-[42rem] overflow-y-auto pr-1">
                    {statSections.map(sec => (
                      <div key={sec.title}>
                        <p className="text-[#d4b45f] text-[11px] font-bold uppercase tracking-[0.18em] mb-1 pb-1 border-b border-[#e6c65a]/25">{sec.title}</p>
                        {sec.rows.map(r => (
                          <div key={r.label}>
                            <div className="flex justify-between text-sm border-b border-white/5 py-1 hover:bg-white/[0.03]">
                              <span className="text-white/60">{r.label}</span>
                              <span className={`font-semibold tabular-nums ${r.value.startsWith('-') ? 'text-red-400' : 'text-white/90'}`}>{r.value}</span>
                            </div>
                            {r.sub?.map(s => (
                              <div key={s.label} className="flex justify-between text-xs pl-3 py-0.5">
                                <span className="text-white/40">{s.label}</span>
                                <span className="text-white/60">{s.value}</span>
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
            </div>
          </aside>
          </div>

        </div>{/* /book */}
          <div className="grid gap-6 items-start mt-6">
          {/* Summary panel */}
          <div className="contents">
            {/* Kit cost */}
            <div className="bb-panel rounded-2xl p-5 shadow-[0_8px_40px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="flex items-baseline justify-between mb-3">
                <h3 className="text-[#f3ecd0] font-bold text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" }}>Kit Cost</h3>
                <span className="flex items-center gap-3">
                  {kitSize > 0 && <span className="text-white/50 text-xs" title="Sum of the equipped items' gear scores">Gear score <span className="text-[#e6c65a] font-bold">{gearScore}</span></span>}
                  {(kitSize > 0 || bag.length > 0) && <button onClick={copyBuyList} className="text-sky-300 text-[11px] font-bold hover:text-sky-200">{buyCopied ? 'Copied!' : 'Copy buy list'}</button>}
                </span>
              </div>
              {kitSize === 0 && bag.length === 0 ? <p className="text-white/40 italic text-sm">Equip pieces to price the kit</p> : (
                <>
                  <div className="mb-3 pb-3 border-b border-[#e6c65a]/20 space-y-1">
                    {([
                      ['Buy now', totalCost, 'cheapest live listing for each piece'],
                      ['Fair value', fairCost, 'estimated market value'],
                      ['Patient', patientCost, 'recent sale average — wait for deals'],
                    ] as const).map(([label, val, hint]) => (
                      <div key={label} className="flex items-baseline justify-between gap-3">
                        <span className="text-white/60 text-xs">{label} <span className="text-white/30">· {hint}</span></span>
                        <span className={`font-bold ${label === 'Buy now' ? 'text-[#f3d77a] text-lg' : 'text-white/80 text-sm'}`} style={label === 'Buy now' ? { fontFamily: "Cinzel, 'Solmoe KimDaeGeon', serif" } : undefined}>{val ? `~${Math.round(val).toLocaleString()}g` : '—'}</span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2">
                    {ALL_SLOTS.filter(s => kit[s.key]).map(s => {
                      const p = kit[s.key];
                      const info = getCachedItem(p.itemId);
                      return (
                        <div key={s.key} className="flex items-center gap-2 bg-white/5 border border-white/10 rounded px-2 py-1.5">
                          {info?.icon_url && <img src={info.icon_url} className="w-6 h-6 object-contain" alt="" />}
                          <div className="min-w-0 flex-1">
                            <p className={`text-xs font-bold capitalize truncate ${RARITY_COLORS[p.rarity] || 'text-white'}`}>{info?.name || p.archetype}</p>
                          </div>
                          <p className="text-yellow-300 text-xs font-bold shrink-0" title={`Buy now ${p.lowestAsk?.toLocaleString() ?? '—'}g · Fair ${p.fairValue?.toLocaleString() ?? '—'}g · Patient ${p.patientValue?.toLocaleString() ?? '—'}g`}>{(p.lowestAsk ?? p.fairValue)?.toLocaleString() ?? '—'}g</p>
                          <Link href={shopUrl(p)} className="text-sky-300 text-[10px] font-bold hover:text-sky-200 shrink-0" title="Open in Item Check">BUY</Link>
                          <button onClick={() => watchPiece(p)} className="text-[#d4b45f] text-[10px] font-bold hover:text-yellow-200 shrink-0" title="Add to Watchlist">WATCH</button>
                        </div>
                      );
                    })}
                    {bag.map(e => {
                      const info = getCachedItem(e.itemId);
                      const each = e.lowestAsk ?? e.fairValue ?? e.patientValue ?? null;
                      return (
                        <div key={`bag-${e.itemId}`} className="flex items-center gap-2 bg-white/5 border border-white/10 rounded px-2 py-1.5">
                          {info?.icon_url && <img src={info.icon_url} className="w-6 h-6 object-contain" alt="" />}
                          <div className="min-w-0 flex-1">
                            <p className={`text-xs font-bold capitalize truncate ${RARITY_COLORS[e.rarity] || 'text-white'}`}>{info?.name || e.archetype} <span className="text-white/40 font-normal">· backpack ×{e.qty}</span></p>
                          </div>
                          <p className="text-yellow-300 text-xs font-bold shrink-0" title={`Buy now ${each?.toLocaleString() ?? '—'}g · Fair ${e.fairValue?.toLocaleString() ?? '—'}g · Patient ${e.patientValue?.toLocaleString() ?? '—'}g`}>{each != null ? `${(each * e.qty).toLocaleString()}g` : '—'}</p>
                          <Link href={`/item-check?item=${encodeURIComponent(e.archetype)}&rarity=${e.rarity}`} className="text-sky-300 text-[10px] font-bold hover:text-sky-200 shrink-0" title="Open in Item Check">BUY</Link>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

          </div>
        </div>
      </div>

      {infoTip && (
        <div className="fixed z-[9999] bg-[#14181f] border rounded px-3 py-2 shadow-2xl w-64 pointer-events-none animate-[tooltipFade_0.15s_ease-out]"
          style={{ left: infoTip.x, top: infoTip.y - 8, transform: 'translateY(-100%)', borderColor: `${infoTip.color}88` }}>
          <p className="font-bold text-sm" style={{ color: infoTip.color }}>{infoTip.title}</p>
          {infoTip.sub && <p className="text-white/40 text-[10px] uppercase tracking-wider mb-1">{infoTip.sub}</p>}
          {infoTip.desc && <p className="text-white/80 text-xs leading-snug line-clamp-[10]">{infoTip.desc}</p>}
        </div>
      )}

      {/* Equipped gear tooltip — item detail primaries + your chosen rolls */}
      {tip && (() => {
        const p = tip.piece;
        const info = getCachedItem(p.itemId);
        const fmtV = (slug: string, v: number) => {
          const d = isPercentAttr(slug) ? v / 10 : v;
          return `${d > 0 ? '+' : ''}${Math.round(d * 100) / 100}${isPercentAttr(slug) ? '%' : ''}`;
        };
        return (
          <div
            className="fixed z-[9999] bg-[#14181f] border border-white/20 rounded px-3 py-2 shadow-2xl w-60 pointer-events-none animate-[tooltipFade_0.15s_ease-out] text-center"
            style={{ left: tip.x, top: tip.y - 8, transform: 'translateY(-100%)' }}
          >
            <p className={`font-bold capitalize ${RARITY_COLORS[p.rarity] || 'text-white'}`}>
              {info?.name || p.archetype.replace(/^id\.item\./, '').replace(/_/g, ' ')}
            </p>
            {info?.flavor && <p className="text-white/40 text-[10px] italic leading-tight mb-0.5">({info.flavor})</p>}
            {info?.effect && <p className="text-amber-200/90 text-[10px] leading-tight mb-0.5">{info.effect}</p>}
            {(info?.primary_attributes || []).map((a: any, i: number) => {
              const slug = a.attribute || a.attribute_id || '';
              const v = a.min ?? a.value ?? a.minimum ?? 0;
              return <p key={`p${i}`} className="text-xs text-white capitalize">{fmtV(slug, v)} {stripP(slug)}</p>;
            })}
            {p.rolls.map((r: any, i: number) => (
              <p key={`r${i}`} className="text-xs text-[#d4b45f] capitalize">+{r.value} {r.label || r.attribute_id.replace(/^id\.attribute\./, '').replace(/_/g, ' ')}</p>
            ))}
          </div>
        );
      })()}
    </div>
  );
}
