'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import Header from '../components/Header';
import Loader from '../components/Loader';
import { getCachedItem, fetchItem, subscribeCache } from '../lib/itemCache';
import { computeStats, feedStat, feedPerkEffect, isPercentAttr, type Attrs } from '../lib/stats';

const backgroundStyle = {
  backgroundImage: 'linear-gradient(rgba(10,20,15,0.6), rgba(10,20,15,0.6)), url("/background.jpg")',
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  backgroundAttachment: 'fixed',
};

const RARITY_CODES: Record<string, number> = {
  poor: 1001, common: 2001, uncommon: 3001, rare: 4001,
  epic: 5001, legendary: 6001, unique: 7001, artifact: 8001,
};

const RARITY_COLORS: Record<string, string> = {
  poor: 'text-gray-500', common: 'text-gray-300', uncommon: 'text-green-300',
  rare: 'text-blue-300', epic: 'text-purple-300', legendary: 'text-orange-300',
  unique: 'text-yellow-300', artifact: 'text-red-400',
};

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
];

const ALL_SLOTS = SECTIONS.flatMap(s => s.slots);
// Off-hand keys that can be occupied by a two-handed main-hand weapon
const OFF_HAND_OF: Record<string, string> = { w1off: 'w1main', w2off: 'w2main' };

const stripP = (s: string) => String(s).replace(/^(primary_|secondary_|effect_)/, '').replace(/_/g, ' ');
const WATCH_KEY = 'krisa_watchlist';



function encodeKitPayload(cls: string, skin: string, pickedPerks: string[], kit: Record<string, Piece>) {
  const payload: any = { c: cls, s: skin, p: pickedPerks };
  payload.k = Object.fromEntries(
    Object.entries(kit).map(([slot, piece]) => [
      slot,
      {
        a: piece.archetype,
        r: piece.rarity,
        rs: piece.rolls.map(r => ({ a: r.attribute_id, v: r.value })),
      },
    ])
  );
  return encodeURIComponent(JSON.stringify(payload));
}

function decodeKitPayload(encoded: string): { c: string; s?: string; p: string[]; k: Record<string, any> } | null {
  try {
    return JSON.parse(decodeURIComponent(encoded));
  } catch { return null; }
}

interface Piece {
  archetype: string;
  rarity: string;
  itemId: string;
  rolls: { attribute_id: string; label: string; value: number }[];
  availAttrs: any[];
  numSecondary: number;
  fairValue: number | null;
  lowestAsk: number | null;
}

function SearchDropdown({ label, options, value, onChange, width = 'w-64' }: {
  label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; width?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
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
  const [itemOptions, setItemOptions] = useState<{ value: string; label: string; rarities: string[]; slot: string; hand?: string; reqClass?: string[] }[]>([]);
  const [kit, setKit] = useState<Record<string, Piece>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ archetype: string; rarity: string; rolls: any[]; availAttrs: any[]; numSecondary: number } | null>(null);
  const [loadingItems, setLoadingItems] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; piece: Piece } | null>(null);
  const [copied, setCopied] = useState(false);

  // Load kit from ?kit=... on first mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const encoded = params.get('kit');
    if (!encoded) return;
    const data = decodeKitPayload(encoded);
    if (!data) return;
    if (data.c) setCls(data.c);
    if (data.s) setSkin(data.s);
    if (Array.isArray(data.p)) setPickedPerks(data.p);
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
        };
        fetchItem(itemId);
      }
      setKit(restored);
    }
  }, []);

  // Keep URL in sync so users can copy the address bar directly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const encoded = encodeKitPayload(cls, skin, pickedPerks, kit);
    const url = new URL(window.location.href);
    url.searchParams.set('kit', encoded);
    window.history.replaceState({}, '', url.toString());
  }, [kit, pickedPerks, cls, skin]);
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

  // All item archetypes with slot info
  useEffect(() => {
    (async () => {
      const all: any[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      for (let p = 0; p < 40; p++) {
        try {
          const res: Response = await fetch(`/api/ddb/v2/items?archetypes=1&limit=50&locale=en${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
          if (!res.ok) break;
          const data: any = await res.json();
          for (const it of data.body || []) {
            const val = it.archetype || it.id || '';
            if (!seen.has(val)) {
              seen.add(val);
              all.push({ value: val, label: it.name || val, rarities: it.rarities || [], slot: it.slot_type || '', hand: it.hand_type || '', reqClass: it.required_class });
            }
          }
          const next: string | null = data.pagination?.next || null;
          if (!next || next === cursor) break;
          cursor = next;
        } catch { break; }
      }
      setItemOptions(all);
      setLoadingItems(false);
    })();
  }, []);

  // Load character skins for the selected class
  useEffect(() => {
    if (!cls) {
      setSkins([]);
      setSkin('');
      return;
    }
    (async () => {
      try {
        const r = await fetch(`/api/ddb/v2/character_skins?locale=en&limit=200&class=${encodeURIComponent(cls)}`);
        const d = r.ok ? await r.json() : null;
        setSkins(d?.body || []);
        setSkin('');
      } catch { setSkins([]); }
    })();
  }, [cls]);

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
          const p = new URLSearchParams({ item_id: itemId, limit: '1', sort: 'price:asc', locale: 'en', has_expired: 'false', listing_state: 'active' });
          for (const ra of rolls) p.set(`secondary[${ra.attribute_id.replace(/^id\.attribute\./, '')}]`, `${ra.value}:9999`);
          const r = await fetch(`/api/ddb/v2/market?${p}`);
          return r.ok ? r.json() : null;
        })(),
      ]);
      const piece: Piece = {
        archetype: draft.archetype, rarity: draft.rarity, itemId,
        rolls, availAttrs: draft.availAttrs, numSecondary: draft.numSecondary,
        fairValue: pc?.body?.valuation?.fair_value ?? null,
        lowestAsk: m?.body?.[0]?.price ?? null,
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
      const list: any[] = JSON.parse(localStorage.getItem(WATCH_KEY) || '[]');
      const attrs: Record<string, number> = {};
      for (const ra of p.rolls) attrs[ra.attribute_id.replace(/^id\.attribute\./, '')] = ra.value;
      if (!list.some(w => w.itemId === p.itemId && JSON.stringify(w.attrs || {}) === JSON.stringify(attrs))) {
        list.push({ itemId: p.itemId, archetype: p.archetype, rarity: p.rarity, target: null, attrs });
        localStorage.setItem(WATCH_KEY, JSON.stringify(list));
        window.dispatchEvent(new Event('watchlist-changed'));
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
    if (selectedClass?.stats) for (const [k, v] of Object.entries(selectedClass.stats)) feedStat(a, k, v as number);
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

  const totalCost = Object.values(kit).reduce((s, p) => s + (p.lowestAsk ?? p.fairValue ?? 0), 0);
  const kitSize = Object.keys(kit).length;

  return (
    <div className="min-h-screen bg-[#0a140f] p-8 relative" style={backgroundStyle}>
      <div className="max-w-[1400px] mx-auto relative z-10">
        <Header />
        <header className="mb-8 text-center">
          <h1 className="text-5xl font-bold mb-2 krisa-gradient" style={{textShadow: 'none', filter: 'drop-shadow(2px 2px 8px rgba(0,0,0,0.9))'}}>Kit Builder</h1>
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
        </header>

        {/* Class + Skin selectors */}
        <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-lg scale-border p-4 mb-6 shadow-2xl">
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <h3 className="text-white font-bold">Class</h3>
            <div className="flex flex-wrap gap-2">
              {classes.map(c => (
                <button key={c.id} onClick={() => { setCls(cls === c.id ? '' : c.id); setPickedPerks([]); }}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-bold transition-colors ${cls === c.id ? 'bg-yellow-500/20 border-yellow-400/60 text-yellow-300' : 'bg-white/5 border-white/20 text-white/70 hover:bg-white/10'}`}
                  title={c.flavor}
                >
                  {c.icon_url && <img src={c.icon_url} className="w-5 h-5" alt="" />}
                  {c.name}
                </button>
              ))}
            </div>
          </div>
          {/* Character skin selector — only shows when a class is selected */}
          {selectedClass && (
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <h3 className="text-white font-bold">Skin</h3>
              <SearchDropdown
                label="No skin..."
                width="w-64"
                options={[{ value: '', label: 'No skin' }, ...skins.map(s => ({ value: s.id, label: s.name }))]}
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
          {/* Perks — up to 4, filtered to the selected class */}
          {selectedClass && (
            <div className="mt-4 pt-4 border-t border-white/10">
              <div className="flex items-center gap-3 mb-2">
                <h3 className="text-white font-bold">Perks</h3>
                <span className="text-white/40 text-xs">{pickedPerks.length}/4 · perk bonuses count as always-on, even ones that only trigger under conditions in-game</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {perks
                  .filter(p => (p.classes || []).some((c: any) => c.id === selectedClass.id) || (p.allowed_classes || []).includes(selectedClass.id) || (p.allowed_classes || []).includes(selectedClass.id.replace(/^id\.class\./, '')))
                  .map(p => {
                    const picked = pickedPerks.includes(p.id);
                    return (
                      <button key={p.id}
                        onClick={() => setPickedPerks(prev => picked ? prev.filter(id => id !== p.id) : prev.length < 4 ? [...prev, p.id] : prev)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-bold transition-colors ${picked ? 'bg-green-500/20 border-green-400/60 text-green-300' : pickedPerks.length >= 4 ? 'bg-white/5 border-white/10 text-white/30 cursor-not-allowed' : 'bg-white/5 border-white/20 text-white/70 hover:bg-white/10'}`}
                        title={p.description}
                      >
                        {p.icon_url && <img src={p.icon_url} className="w-5 h-5" alt="" />}
                        {p.name}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          {/* Gear grid */}
          <div className="lg:col-span-2 bg-white/5 backdrop-blur-md border border-white/10 rounded-lg scale-border p-4 shadow-2xl">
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
                        if (cls && o.reqClass?.length && !o.reqClass.includes(cls) && !o.reqClass.includes(cls.replace(/^id\.class\./, ''))) return false;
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

            <h3 className="text-white font-bold mb-3">Gear <span className="text-white/40 font-normal text-xs">click a slot to equip</span></h3>
            {loadingItems ? <Loader /> : (
              <div>
                {SECTIONS.map(sec => (
                  <div key={sec.title} className="mb-4">
                    <p className="text-white/60 text-xs font-bold uppercase mb-2">{sec.title}</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {sec.slots.map(s => {
                        const piece = kit[s.key];
                        const info = piece ? getCachedItem(piece.itemId) : null;
                        const occupied = OFF_HAND_OF[s.key] && offHandOccupied(s.key);
                        return (
                          <button
                            key={s.key}
                            onClick={() => !occupied && openSlot(s.key)}
                            disabled={!!occupied}
                            onMouseEnter={e => { if (piece) { const r = e.currentTarget.getBoundingClientRect(); setTip({ x: r.left + r.width / 2 - 120, y: r.top, piece }); } }}
                            onMouseLeave={() => setTip(null)}
                            className={`relative border rounded p-3 flex flex-col items-center justify-center gap-2 transition-colors ${occupied ? 'bg-white/[0.02] border-white/5 opacity-50 cursor-not-allowed' : piece ? 'bg-white/10 border-white/25 hover:bg-white/15' : 'bg-white/[0.03] border-white/10 border-dashed hover:bg-white/5'}`}
                          >
                            <span className="text-white/40 text-[10px] uppercase font-bold absolute top-1 left-2">{s.label}</span>
                            {occupied ? (
                              <span className="text-white/25 text-xs italic mt-3">2H</span>
                            ) : piece ? (
                              <>
                                {info?.icon_url ? (
                                  <img src={info.icon_url} className={`w-12 h-12 object-contain icon-halo icon-halo-${piece.rarity}`} alt="" />
                                ) : (
                                  <span className="w-12 h-12 rounded bg-white/5" />
                                )}
                                <p className={`text-xs font-bold capitalize text-center leading-tight ${RARITY_COLORS[piece.rarity] || 'text-white'}`}>{info?.name || piece.archetype.replace(/^id\.item\./, '').replace(/_/g, ' ')}</p>
                                <div className="flex items-center gap-2 mt-0.5">
                                  <Link href={shopUrl(piece)} onClick={e => e.stopPropagation()} className="text-sky-300 text-[9px] font-bold hover:text-sky-200" title="Open in Item Check">BUY</Link>
                                  <button onClick={e => { e.stopPropagation(); watchPiece(piece); }} className="text-[#d4b45f] text-[9px] font-bold hover:text-yellow-200" title="Add to Watchlist">WATCH</button>
                                </div>
                              </>
                            ) : (
                              <span className="text-white/20 text-[10px] uppercase font-bold mt-3">+</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Summary panel */}
          <div className="space-y-6">
            {/* Kit cost */}
            <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-lg scale-border p-4 shadow-2xl">
              <h3 className="text-white font-bold mb-3">Kit Cost</h3>
              {kitSize === 0 ? <p className="text-white/40 italic text-sm">Equip pieces to price the kit</p> : (
                <>
                  <p className="text-yellow-300 text-3xl font-bold mb-3">{totalCost ? `~${Math.round(totalCost).toLocaleString()}g` : '—'}</p>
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
                          <p className="text-yellow-300 text-xs font-bold shrink-0">{(p.lowestAsk ?? p.fairValue)?.toLocaleString() ?? '—'}g</p>
                          <Link href={shopUrl(p)} className="text-sky-300 text-[10px] font-bold hover:text-sky-200 shrink-0" title="Open in Item Check">BUY</Link>
                          <button onClick={() => watchPiece(p)} className="text-[#d4b45f] text-[10px] font-bold hover:text-yellow-200 shrink-0" title="Add to Watchlist">WATCH</button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Full stat sheet — in-game style details panel */}
            <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-lg scale-border p-4 shadow-2xl">
              <h3 className="text-white font-bold mb-3">Stats {selectedClass && <span className="text-white/40 font-normal text-xs">incl. {selectedClass.name} base</span>}</h3>
              {!selectedClass && kitSize === 0 ? (
                <p className="text-white/40 italic text-sm">Pick a class and equip pieces</p>
              ) : (
                <div className="space-y-4 max-h-[42rem] overflow-y-auto pr-1">
                  {statSections.map(sec => (
                    <div key={sec.title}>
                      <p className="text-[#d4b45f] text-[10px] font-bold uppercase tracking-wider mb-1">{sec.title}</p>
                      {sec.rows.map(r => (
                        <div key={r.label}>
                          <div className="flex justify-between text-sm border-b border-white/5 py-0.5">
                            <span className="text-white/60">{r.label}</span>
                            <span className={`font-bold ${r.value.startsWith('-') ? 'text-red-400' : 'text-white/90'}`}>{r.value}</span>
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
          </div>
        </div>
      </div>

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
