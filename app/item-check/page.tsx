'use client';

import React, { useEffect, useRef, useState } from 'react';
import Header from '../components/Header';
import Loader from '../components/Loader';
import LoadError from '../components/LoadError';
import { getCachedItem, fetchItem, subscribeCache, getCachedSales, fetchSales, loadCatalog } from '../lib/itemCache';
import { isScrolling, onScrollStart } from '../lib/scrollState';
import { loadWatch, saveWatch } from '../lib/watchlist';
import { nameClass } from '../lib/names';

function Sparkline({ data }: { data: { price: number; at: number }[] }) {
  if (data.length < 2) return null;
  const W = 200, H = 36;
  const prices = data.map(d => d.price);
  const min = Math.min(...prices), max = Math.max(...prices);
  const span = max - min || 1;
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * W},${H - 4 - ((d.price - min) / span) * (H - 8)}`).join(' ');
  const last = pts.split(' ').pop()!.split(',');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-9 mt-1">
      <polyline points={pts} fill="none" stroke="#38bdf8" strokeWidth="1.5" />
      <circle cx={last[0]} cy={last[1]} r="2.5" fill="#facc15" />
    </svg>
  );
}

const RARITY_CODES: Record<string, number> = {
  poor: 1001, common: 2001, uncommon: 3001, rare: 4001,
  epic: 5001, legendary: 6001, unique: 7001, artifact: 8001,
};

const RARITY_ORDER = ['poor', 'common', 'uncommon', 'rare', 'epic', 'legendary', 'unique', 'artifact'];

const RARITY_COLORS: Record<string, string> = {
  poor: 'text-gray-500', common: 'text-gray-300', uncommon: 'text-green-300',
  rare: 'text-blue-300', epic: 'text-purple-300', legendary: 'text-orange-300',
  unique: 'text-yellow-300', artifact: 'text-red-400',
};

const LINE_COLORS: Record<string, string> = {
  poor: '#6b7280', common: '#d1d5db', uncommon: '#4ade80', rare: '#60a5fa',
  epic: '#c084fc', legendary: '#fb923c', unique: '#facc15', artifact: '#f87171',
};

const GRADE_COLORS: Record<string, string> = {
  S: 'text-purple-300', A: 'text-red-300', B: 'text-orange-300',
  C: 'text-yellow-300', D: 'text-green-300', F: 'text-gray-400',
};

const parseT = (t: string) => new Date(t.replace(' ', 'T').replace(/\+00$/, 'Z'));
const fmt = (n: number | null | undefined) => n == null ? '-' : n.toLocaleString();
const compact = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(n % 1000 ? 1 : 0)}k` : String(Math.round(n));
const timeAgo = (ts: string) => {
  const m = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
};

function SearchDropdown({ label, options, value, onChange, width = 'w-64' }: {
  label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; width?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  const filtered = search ? options.filter(o => o.label.toLowerCase().includes(search.toLowerCase())) : options;
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className={`px-3 py-2 bg-white/10 border rounded text-sm flex items-center justify-between gap-2 ${width} ${value ? 'border-yellow-400/60 text-yellow-300' : 'border-white/20 text-white/80 hover:bg-white/20'}`}>
        <span className="truncate">{options.find(o => o.value === value)?.label || label}</span>
        <svg className="w-3 h-3 opacity-60 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open && (
        <div className="absolute z-[9999] mt-1 w-64 bg-[#14181f] border border-white/20 rounded shadow-2xl">
          <div className="p-2 border-b border-white/10">
            <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search..." className="w-full px-2 py-1 bg-white/10 border border-white/20 rounded text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/40" />
          </div>
          <div className="max-h-60 overflow-y-auto">
            {filtered.map(o => (
              <button key={o.value} onClick={() => { onChange(o.value); setOpen(false); setSearch(''); }} className={`w-full px-3 py-1.5 text-left text-sm hover:bg-white/10 capitalize ${value === o.value ? 'text-yellow-300 bg-white/5' : 'text-white/90'}`}>{o.label}</button>
            ))}
            {filtered.length === 0 && <p className="px-3 py-2 text-sm text-white/40">No matches</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function PriceChart({ times, avg, min, max, volume, color, timeRange, sales }: {
  times: string[]; avg: (number | null)[]; min: (number | null)[]; max: (number | null)[]; volume: number[]; color: string; timeRange: string;
  sales: { t: number; price: number }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null);
  const YW = 52, XH = 22, W = 740, H = 240;
  const plotW = W - YW - 10, plotH = H - XH - 12;
  const xOf = (i: number) => YW + (i / Math.max(1, times.length - 1)) * plotW;

  // Auto-scale: base 5k, jump to round tens-of-thousands for expensive items
  const dataMax = Math.max(0, ...max.filter((v): v is number => v != null), ...avg.filter((v): v is number => v != null), ...sales.map(s => s.price ?? 0));
  const baseMax = dataMax <= 5000 ? 5000 : Math.ceil(dataMax / 10000) * 10000;
  const yMax = baseMax * zoom;
  const yOf = (v: number) => 12 + (1 - v / yMax) * plotH;
  // ~10 tick lines; step grows with the scale
  const tickStep = yMax <= 5000 ? 500 : Math.ceil(yMax / 10 / 1000) * 1000;
  const yTicks = Array.from({ length: Math.floor(yMax / tickStep) + 1 }, (_, i) => i * tickStep);
  const labelEvery = Math.max(1, Math.ceil(times.length / 6));
  const fmtT = (t: string) => {
    const d = parseT(t);
    return timeRange === '1h' || timeRange === '24h'
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const onMove = (e: React.MouseEvent) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((e.clientX - rect.left) / rect.width) * W;
    setHover(Math.max(0, Math.min(times.length - 1, Math.round(((x - YW) / plotW) * (times.length - 1)))));
  };

  // Band drawn per consecutive run so sparse buckets don't smear a giant wedge
  const bandPaths: string[] = (() => {
    const paths: string[] = [];
    let run: number[] = [];
    const flush = () => {
      if (run.length < 2) { run = []; return; }
      const top = run.map(i => `L${xOf(i).toFixed(1)},${yOf(max[i]!).toFixed(1)}`).join(' ');
      const bot = [...run].reverse().map(i => `L${xOf(i).toFixed(1)},${yOf(min[i]!).toFixed(1)}`).join(' ');
      paths.push(`M${top.slice(1)} ${bot} Z`);
      run = [];
    };
    times.forEach((_, i) => {
      if (max[i] != null && min[i] != null) run.push(i);
      else flush();
    });
    flush();
    return paths;
  })();

  const avgPath = (() => {
    let d = '', open = false, last = -1;
    avg.forEach((v, i) => {
      if (v == null) { open = false; return; }
      const gap = last !== -1 && i - last > 1;
      d += `${open && !gap ? ' L' : ' M'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`;
      open = true; last = i;
    });
    return d;
  })();

  const bridgePath = (() => {
    let d = '', last = -1;
    avg.forEach((v, i) => {
      if (v == null) return;
      if (last !== -1 && i - last > 1) d += ` M${xOf(last).toFixed(1)},${yOf(avg[last]!).toFixed(1)} L${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`;
      last = i;
    });
    return d;
  })();

  return (
    <div className="relative">
      <div className="absolute top-0 right-0 z-10 flex gap-1">
        <button onClick={() => setZoom(z => z / 2)} disabled={zoom <= 1} className="w-6 h-6 bg-white/10 border border-white/20 rounded text-white/80 text-xs font-bold hover:bg-white/20 disabled:opacity-30" title="Zoom in">+</button>
        <button onClick={() => setZoom(z => Math.min(z * 2, 32))} className="w-6 h-6 bg-white/10 border border-white/20 rounded text-white/80 text-xs font-bold hover:bg-white/20" title="Zoom out">−</button>
        {zoom !== 1 && <button onClick={() => setZoom(1)} className="px-1.5 h-6 bg-white/10 border border-white/20 rounded text-white/60 text-[10px] hover:bg-white/20" title="Reset zoom">1:1</button>}
      </div>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-64" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {yTicks.map(v => (
          <g key={v}>
            <line x1={YW} x2={W - 8} y1={yOf(v)} y2={yOf(v)} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <text x={YW - 6} y={yOf(v) + 3} textAnchor="end" fontSize="9" fill="rgba(255,255,255,0.4)">{compact(v)}</text>
          </g>
        ))}
        {times.map((t, i) => i % labelEvery === 0 ? <text key={i} x={xOf(i)} y={H - 6} textAnchor="middle" fontSize="9" fill="rgba(255,255,255,0.4)">{fmtT(t)}</text> : null)}
        {bandPaths.map((d, i) => <path key={i} d={d} fill={color} opacity="0.12" />)}
        <path d={bridgePath} fill="none" stroke={color} strokeWidth="1" strokeDasharray="4 4" opacity="0.35" />
        <path d={avgPath} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
        {avg.map((v, i) => v != null && avg[i-1] == null && avg[i+1] == null ? <circle key={i} cx={xOf(i)} cy={yOf(v)} r="2.2" fill={color} /> : null)}
        {/* Individual sale dots — positioned by exact timestamp */}
        {(() => {
          if (!times.length || !sales.length) return null;
          const t0 = parseT(times[0]).getTime();
          const t1 = parseT(times[times.length - 1]).getTime();
          const span = t1 - t0 || 1;
          return sales.map((s, i) => {
            if (s.t < t0 || s.t > t1 || s.price == null || s.price > yMax) return null;
            const x = YW + ((s.t - t0) / span) * plotW;
            return <circle key={`sale-${i}`} cx={x} cy={yOf(s.price)} r="2.5" fill="#fff" stroke={color} strokeWidth="1.5" opacity="0.9" />;
          });
        })()}
        {hover != null && times[hover] && (
          <>
            <line x1={xOf(hover)} x2={xOf(hover)} y1={10} y2={10 + plotH} stroke="rgba(255,255,255,0.25)" strokeWidth="1" strokeDasharray="3 3" />
            {avg[hover] != null && <circle cx={xOf(hover)} cy={yOf(avg[hover]!)} r="3.5" fill={color} stroke="#14181f" strokeWidth="1" />}
          </>
        )}
      </svg>
      {hover != null && times[hover] && (() => {
        const pct = (xOf(hover) / W) * 100;
        const flip = pct > 62;
        return (
          <div className="absolute top-2 bg-[#14181f] border border-white/20 rounded px-2 py-1.5 text-xs pointer-events-none shadow-xl" style={flip ? { right: `${100 - pct + 1.5}%` } : { left: `${pct + 1.5}%` }}>
            <p className="text-white/60 mb-0.5">{timeRange === '1h' || timeRange === '24h' ? parseT(times[hover]).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : parseT(times[hover]).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit' })}</p>
            {avg[hover] != null && <p style={{ color }}>avg {Math.round(avg[hover]!).toLocaleString()}g</p>}
            {min[hover] != null && max[hover] != null && <p className="text-white/50">{Math.round(min[hover]!).toLocaleString()} – {Math.round(max[hover]!).toLocaleString()}g</p>}
            <p className="text-white/50">{volume[hover]} sales</p>
          </div>
        );
      })()}
    </div>
  );
}

interface RolledAttr { attribute_id: string; label: string; value: number }

export default function ItemCheck() {
  const [itemOptions, setItemOptions] = useState<{ value: string; label: string; rarities: string[] }[]>([]);
  const [selected, setSelected] = useState('');
  const [rarity, setRarity] = useState('');
  const [variants, setVariants] = useState<any[]>([]);
  const [availAttrs, setAvailAttrs] = useState<any[]>([]);
  const [rolled, setRolled] = useState<RolledAttr[]>([]);
  const [priceCheck, setPriceCheck] = useState<any>(null);
  const [history, setHistory] = useState<{ t: string; avg: number | null; min: number | null; max: number | null; volume: number }[]>([]);
  const [timeRange, setTimeRange] = useState<'1h' | '24h' | '7d' | '30d' | '90d' | '1y'>('7d');
  const [listings, setListings] = useState<any[]>([]);
  const [sources, setSources] = useState<any>(null);
  const [chatMsgs, setChatMsgs] = useState<any[]>([]);
  const [listingTip, setListingTip] = useState<{ x: number; y: number; l: any } | null>(null);
  useEffect(() => onScrollStart(() => setListingTip(null)), []);
  const [chatTip, setChatTip] = useState<{ x: number; y: number; item: any } | null>(null);
  useEffect(() => onScrollStart(() => setChatTip(null)), []);
  const [, forceRender] = useState(0);
  useEffect(() => subscribeCache(() => forceRender(n => n + 1)), []);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noEstimate, setNoEstimate] = useState(false);
  const restored = useRef(false);

  // Load item archetypes (shared, cached catalog)
  useEffect(() => {
    loadCatalog().then(all => setItemOptions(all.map(i => ({ value: i.value, label: i.label, rarities: i.rarities }))));
  }, []);

  // URL restore — item, rarity, and any rolled attribute params (e.g. ?strength=3)
  const pendingRolls = useRef<[string, number][]>([]);
  useEffect(() => {
    if (restored.current || !itemOptions.length) return;
    const sp = new URLSearchParams(window.location.search);
    const rawItem = sp.get('item'), rar = sp.get('rarity');
    let opt = rawItem ? itemOptions.find(o => o.value === rawItem) : undefined;
    let resolvedRar = rar ? rar.toLowerCase() : rar;
    if (!opt && rawItem) {
      // Links may carry a full item_id with a rarity suffix (e.g. id.item.foo_4001) — retry on the archetype
      const stripped = rawItem.replace(/_\d+$/, '');
      opt = itemOptions.find(o => o.value === stripped);
      if (opt && !resolvedRar) {
        const suffix = rawItem.slice(stripped.length + 1);
        resolvedRar = Object.keys(RARITY_CODES).find(k => String(RARITY_CODES[k]) === suffix) || null;
      }
    }
    if (opt) {
      setSelected(opt.value);
      if (resolvedRar) setRarity(resolvedRar);
      for (const [k, v] of sp.entries()) {
        if (k === 'item' || k === 'rarity') continue;
        const n = parseFloat(v);
        if (!isNaN(n)) pendingRolls.current.push([k, n]);
      }
    }
    restored.current = true;
  }, [itemOptions]);

  // Apply pending roll params once available_attributes are known
  useEffect(() => {
    if (!pendingRolls.current.length || !availAttrs.length) return;
    const next: RolledAttr[] = [];
    for (const [slug, val] of pendingRolls.current) {
      const attr = availAttrs.find(a => String(a.attribute_id).replace(/^id\.attribute\./, '') === slug);
      if (attr) next.push({ attribute_id: attr.attribute_id, label: attr.label || slug, value: val });
    }
    pendingRolls.current = [];
    if (next.length) { setRolled(next); runCheckWith(next); }
  }, [availAttrs]);

  const runCheckWith = async (rolls: RolledAttr[]) => {
    if (!itemId) return;
    try {
      const params = new URLSearchParams({ item_id: itemId, locale: 'en' });
      for (const ra of rolls) {
        if (ra.attribute_id && !isNaN(ra.value)) params.set(`attributes[${ra.attribute_id.replace(/^id\.attribute\./, '')}]`, String(ra.value));
      }
      const res = await fetch(`/api/ddb/v2/price-checks?${params}`);
      if (res.ok) setPriceCheck((await res.json()).body);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!restored.current) return;
    const sp = new URLSearchParams();
    if (selected) sp.set('item', selected);
    if (rarity) sp.set('rarity', rarity);
    for (const ra of rolled) {
      if (ra?.attribute_id && !isNaN(ra.value)) sp.set(ra.attribute_id.replace(/^id\.attribute\./, ''), String(ra.value));
    }
    const qs = sp.toString();
    window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
  }, [selected, rarity, rolled]);

  const itemId = selected && rarity ? `${selected}_${RARITY_CODES[rarity]}` : null;

  // Watch state mirrors the home watchlist (same entry shape: itemId + rolled attrs)
  const [watched, setWatched] = useState(false);
  useEffect(() => {
    const update = () => {
      if (!itemId) { setWatched(false); return; }
      try {
        const attrs: Record<string, number> = {};
        for (const ra of rolled) {
          if (ra?.attribute_id && !isNaN(ra.value)) attrs[ra.attribute_id.replace(/^id\.attribute\./, '')] = ra.value;
        }
        setWatched(loadWatch().some(w => w.itemId === itemId && JSON.stringify(w.attrs || {}) === JSON.stringify(attrs)));
      } catch { setWatched(false); }
    };
    update();
    window.addEventListener('watchlist-changed', update);
    return () => window.removeEventListener('watchlist-changed', update);
  }, [itemId, rolled]);

  // Load everything when item+rarity chosen
  useEffect(() => {
    setVariants([]); setAvailAttrs([]); setHistory([]); setListings([]); setSources(null); setPriceCheck(null); setRolled([]); setChatMsgs([]); setError(null); setNoEstimate(false);
    if (!itemId || !selected) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        // All rarity variants w/ full detail
        const listRes = await fetch(`/api/ddb/v2/items?archetype=${encodeURIComponent(selected)}&limit=20&locale=en`);
        const listData = listRes.ok ? await listRes.json() : { body: [] };
        const rows = listData.body || [];
        const details = await Promise.all(rows.map(async (it: any) => {
          const r = await fetch(`/api/ddb/v2/items/${it.id}?locale=en`);
          const d = r.ok ? await r.json() : null;
          return { ...(d?.body || {}), id: it.id };
        }));
        details.sort((a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity));
        if (!cancelled) setVariants(details);

        // Price check (base, no rolls) — also gives available_attributes
        const pc = await fetch(`/api/ddb/v2/price-checks?item_id=${itemId}&locale=en`);
        const pcData = pc.ok ? await pc.json() : null;
        if (!cancelled) {
          if (pcData?.body) {
            setAvailAttrs(pcData.body.available_attributes?.secondary || []);
            setPriceCheck(pcData.body);
          } else {
            setNoEstimate(true);
          }
        }

        // Price history for THIS rarity variant — interval sized to the range
        const interval = { '1h': '1m', '24h': '15m', '7d': '6h', '30d': '1d', '90d': '3d', '1y': '1w' }[timeRange];
        const limit = { '1h': 60, '24h': 96, '7d': 28, '30d': 30, '90d': 30, '1y': 52 }[timeRange];
        const rangeSecs = { '1h': 3600, '24h': 86400, '7d': 604800, '30d': 2592000, '90d': 7776000, '1y': 31536000 }[timeRange];
        const from = new Date(Date.now() - rangeSecs * 1000).toISOString();
        const h = await fetch(`/api/ddb/v2/market/analytics/${itemId}/prices/history?interval=${interval}&limit=${limit}&from=${encodeURIComponent(from)}`);
        const hd = h.ok ? await h.json() : null;
        if (!cancelled) setHistory((hd?.body?.series || []).map((b: any) => ({ t: b.timestamp, avg: b.avg, min: b.min, max: b.max, volume: b.volume ?? 0 })));

        // Sources
        const s = await fetch(`/api/ddb/v2/items/${itemId}/sources?locale=en`);
        const sd = s.ok ? await s.json() : null;
        if (!cancelled) setSources(sd?.body || null);

        // Recent listings — active (live, not expired) + inferred sales (missing)
        const m = await fetch(`/api/ddb/v2/market?item_id=${itemId}&limit=25&sort=created_at:desc&locale=en`);
        const md = m.ok ? await m.json() : { body: [] };
        if (!cancelled) {
          setListings((md.body || []).filter((l: any) => {
            const state = l.listing_state;
            if (state === 'active') return new Date(l.expires_at) > new Date(); // genuinely live
            return state === 'missing' || state === 'sold'; // inferred/confirmed sale
          }));
        }

        // Trade chat mentions (past 24h) — match by archetype in attached items
        const c = await fetch('/api/ddb/v2/trades/chat?limit=25&locale=en');
        const cd = c.ok ? await c.json() : { body: [] };
        if (!cancelled) {
          const cutoff = Date.now() - 24 * 60 * 60 * 1000;
          setChatMsgs((cd.body || []).filter((msg: any) =>
            new Date(msg.timestamp).getTime() >= cutoff &&
            (msg.items || []).some((it: any) => it.archetype === selected || (it.item_id || '').replace(/_\d+$/, '') === selected)
          ));
        }
      } catch { /* ignore */ }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [selected, rarity, timeRange]);

  // Poll trade chat for new mentions every 20s (skipped while the tab is hidden)
  useEffect(() => {
    if (!selected) return;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const c = await fetch('/api/ddb/v2/trades/chat?limit=25&locale=en');
        const cd = c.ok ? await c.json() : { body: [] };
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        setChatMsgs((cd.body || []).filter((msg: any) =>
          new Date(msg.timestamp).getTime() >= cutoff &&
          (msg.items || []).some((it: any) => it.archetype === selected || (it.item_id || '').replace(/_\d+$/, '') === selected)
        ));
      } catch { /* ignore */ }
    };
    const interval = setInterval(poll, 20000);
    return () => clearInterval(interval);
  }, [selected]);

  const runCheck = async () => {
    if (!itemId) return;
    setChecking(true);
    setError(null);
    try {
      const params = new URLSearchParams({ item_id: itemId, locale: 'en' });
      for (const ra of rolled) {
        if (ra.attribute_id && !isNaN(ra.value)) params.set(`attributes[${ra.attribute_id.replace(/^id\.attribute\./, '')}]`, String(ra.value));
      }
      const res = await fetch(`/api/ddb/v2/price-checks?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setPriceCheck(data.body);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Price check failed');
    }
    setChecking(false);
  };

  const detail = variants.find(v => v.rarity === rarity) || variants[0] || null;
  const rarityColor = RARITY_COLORS[rarity] || 'text-gray-300';
  const chartColor = LINE_COLORS[rarity] || '#facc15';
  const numSecondary = detail?.num_secondary_attributes || 0;
  const raritiesPresent = variants.map(v => v.rarity).filter(Boolean);

  const confidenceColor = (c: string) => ({ low: 'text-red-400', medium: 'text-yellow-300', high: 'text-green-400' }[c] || 'text-white/60');
  const confLabel = (c: string) => ({ low: 'Rough estimate — treat with caution.', medium: 'Useful directional estimate. Comparable sales exist, but leave room when listing.', high: 'Strong estimate backed by dense comparable data.' }[c] || '');

  return (
    <div className="min-h-screen p-8 relative">

      <div className="max-w-[1200px] mx-auto relative z-10">
        <Header />
        <header className="mb-8 text-center">
          <h1 className="text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Item Check</h1>
          <p className="text-[#d4b45f]" style={{textShadow: '1px 1px 4px rgba(0,0,0,0.8)'}}>Price check + full item database</p>
        </header>

        {/* Selection bar */}
        <div className="relative z-40 bb-panel rounded-2xl px-4 py-4 mb-6 shadow-2xl">
          <div className="flex flex-wrap items-center gap-3">
            <SearchDropdown label="Select Item..." options={itemOptions} value={selected} onChange={(v) => { setSelected(v); setRarity(''); }} width="w-72" />
            <SearchDropdown
              label="Rarity..." width="w-40"
              options={(itemOptions.find(o => o.value === selected)?.rarities || []).map(r => ({ value: r, label: r }))}
              value={rarity} onChange={setRarity}
            />
            <div className="ml-auto flex gap-2">
              {itemId && (
                <button
                  onClick={() => {
                    try {
                      const list = loadWatch();
                      const attrs: Record<string, number> = {};
                      for (const ra of rolled) {
                        if (ra?.attribute_id && !isNaN(ra.value)) attrs[ra.attribute_id.replace(/^id\.attribute\./, '')] = ra.value;
                      }
                      const idx = list.findIndex(w => w.itemId === itemId && JSON.stringify(w.attrs || {}) === JSON.stringify(attrs));
                      if (idx >= 0) list.splice(idx, 1);
                      else list.push({ itemId, archetype: selected, rarity, target: null, attrs });
                      saveWatch(list);
                    } catch { /* ignore */ }
                  }}
                  className={`px-4 py-2 border rounded text-sm font-bold ${watched ? 'bg-yellow-500/25 border-yellow-400/60 text-yellow-300' : 'bg-white/10 border-white/20 text-white hover:bg-white/20'}`}
                >{watched ? '★ Watching' : '☆ Watch'}</button>
              )}
              {selected && <button onClick={() => { setSelected(''); setRarity(''); }} className="px-4 py-2 bg-white/10 border border-white/20 rounded text-sm text-white font-bold hover:bg-white/20">Clear</button>}
              <button onClick={runCheck} disabled={!itemId || checking} className="px-6 py-2 bg-yellow-500/20 border border-yellow-400/60 rounded text-sm text-yellow-300 font-bold hover:bg-yellow-500/30 disabled:opacity-30 disabled:cursor-not-allowed">
                {checking ? 'Checking...' : 'Check Price'}
              </button>
            </div>
          </div>

          {/* Roll slots */}
          {numSecondary > 0 && availAttrs.length > 0 && (
            <div className="flex flex-wrap items-end gap-3 mt-4 pt-4 border-t border-white/10">
              {Array.from({ length: numSecondary }).map((_, slot) => (
                <div key={slot} className="flex items-center gap-2">
                  <SearchDropdown
                    label={`Secondary Attribute ${slot + 1}`} width="w-56"
                    options={availAttrs
                      .filter(a => !rolled.some((r, i) => i !== slot && r?.attribute_id === a.attribute_id))
                      .map(a => ({ value: a.attribute_id, label: `${a.label} (${a.minimum}-${a.maximum}${a.percentage ? '%' : ''})` }))}
                    value={rolled[slot]?.attribute_id || ''}
                    onChange={(v) => {
                      const attr = availAttrs.find(a => a.attribute_id === v);
                      const next = [...rolled];
                      next[slot] = { attribute_id: v, label: attr?.label || '', value: next[slot]?.value ?? NaN };
                      setRolled(next);
                    }}
                  />
                  {rolled[slot]?.attribute_id && (
                    <input type="number" step="any" value={isNaN(rolled[slot]?.value) ? '' : rolled[slot].value}
                      onChange={(e) => { const next = [...rolled]; next[slot] = { ...next[slot], value: e.target.value === '' ? NaN : parseFloat(e.target.value) }; setRolled(next); }}
                      placeholder="Value" className="w-24 px-3 py-2 bg-white/10 border border-white/20 rounded text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/40" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {error && <LoadError compact message={error} onRetry={runCheck} />}
        {loading && <div className="text-center"><Loader size={40} /><p className="text-[#d4b45f] mt-2">Loading item data...</p></div>}
        {!selected && <div className="bb-panel rounded-2xl p-12 shadow-2xl text-center"><p className="text-white/50">Select an item and rarity</p></div>}
        {noEstimate && !loading && selected && !priceCheck && (
          <div className="bb-panel rounded-2xl p-6 mb-6 shadow-2xl text-center">
            <p className="text-white/60 text-sm">No market estimate for this item at this rarity — likely too few comparable sales. Listings, history, and trade chat below may still help price it.</p>
          </div>
        )}

        {/* ============ PRICE CHECK RESULTS ============ */}
        {priceCheck && !loading && (() => {
          const selSecondary = priceCheck.selection?.secondary || [];
          const availSecondary = priceCheck.available_attributes?.secondary || [];
          const rollDetails = selSecondary.map((a: any) => {
            const slug = (a.attribute_id || '').replace(/^id\.attribute\./, '');
            const avail = availSecondary.find((x: any) => (x.attribute_id || '').replace(/^id\.attribute\./, '') === slug);
            const min = avail?.minimum ?? 0, max = avail?.maximum ?? 0;
            const pct = max > min ? Math.round(((a.value - min) / (max - min)) * 100) : 100;
            return { ...a, min, max, pct, grade: avail?.model?.grade || '-', percentage: avail?.percentage };
          });
          const rollQuality = rollDetails.length ? Math.round(rollDetails.reduce((s: number, r: any) => s + r.pct, 0) / rollDetails.length) : null;
          const gradeColor = (g: string) => GRADE_COLORS[g?.toUpperCase()] || 'text-white/60';

          const checked = new Map<string, { value: number; formatted: string }>();
          for (const a of selSecondary) checked.set((a.attribute_id || '').replace(/^id\.attribute\./, ''), { value: a.value, formatted: a.formatted_value || String(a.value) });
          const secondaryIds = new Set<string>(availSecondary.map((a: any) => (a.attribute_id || '').replace(/^id\.attribute\./, '')));
          const seenIds = new Set<string>();
          const evidence = [
            ...(priceCheck.similar_sales || []).map((s: any) => ({ ...s, kind: 'Sold', time: s.sold_at })),
            ...(priceCheck.similar_listings || []).map((s: any) => ({ ...s, kind: 'Live', time: s.listed_at })),
          ].filter(s => { if (seenIds.has(s.listing_id)) return false; seenIds.add(s.listing_id); return true; })
           .sort((a, b) => (b.similarity || 0) - (a.similarity || 0));
          // DarkerDB's lowest_ask is where its price bunch starts, not the cheapest ask, so a much
          // cheaper live copy could sit right below a higher "floor". Show the cheapest live listing
          // among the closest copies instead (within 10 points of the best match).
          const liveClose = (priceCheck.similar_listings || []).filter((s: any) => typeof s.price === 'number');
          const bestLive = liveClose.reduce((m: number, s: any) => Math.max(m, s.similarity || 0), 0);
          const closePrices = liveClose.filter((s: any) => (s.similarity || 0) >= bestLive - 10).map((s: any) => s.price);
          const cheapestClose: number | undefined = closePrices.length ? Math.min(...closePrices) : undefined;
          // With no rolls picked there is nothing to compare, so evidence just lists each copy's stats.
          const comparing = checked.size > 0;

          return (
            <div className="space-y-4 mb-8">
              {/* Hero valuation */}
              <div className="bb-panel rounded-2xl p-6 shadow-2xl">
                <div className="flex items-center gap-4 mb-4">
                  {priceCheck.item?.icon_url && <img src={priceCheck.item.icon_url} alt={priceCheck.item?.name} className="w-20 h-20 object-contain drop-shadow-lg" />}
                  <div>
                    <h2 className={`text-3xl font-bold ${RARITY_COLORS[priceCheck.item?.rarity?.toLowerCase()] || 'text-white'}`}>{priceCheck.item?.name}</h2>
                    <p className="text-white/60 text-sm capitalize">{priceCheck.item?.rarity}</p>
                    {detail?.flavor && <p className="text-white/50 italic text-sm mt-1">{detail.flavor}</p>}
                  </div>
                </div>

                {/* Item stats */}
                {detail && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-1 mb-4 text-sm">
                    <p className="text-white/50">Slot: <span className="text-white capitalize">{detail.slot_type || '-'}</span></p>
                    <p className="text-white/50">Type: <span className="text-white capitalize">{detail.item_type || '-'}{detail.armor_type ? ` (${detail.armor_type})` : ''}{detail.weapon_type ? ` (${detail.weapon_type})` : ''}</span></p>
                    <p className="text-white/50">Rarities: <span className="text-white">{raritiesPresent.length} ({raritiesPresent[0] ? raritiesPresent[0][0].toUpperCase() + raritiesPresent[0].slice(1) : ''} – {raritiesPresent[raritiesPresent.length-1] ? raritiesPresent[raritiesPresent.length-1][0].toUpperCase() + raritiesPresent[raritiesPresent.length-1].slice(1) : ''})</span></p>
                    <p className="text-white/50">Size: <span className="text-white">{detail.inventory_width} × {detail.inventory_height}</span></p>
                    <p className="text-white/50">Gear score: <span className="text-white">{Math.min(...variants.map(v => v.gear_score ?? 0))} – {Math.max(...variants.map(v => v.gear_score ?? 0))}</span></p>
                    <p className="text-white/50">Vendor: <span className="text-white">{Math.min(...variants.map(v => v.vendor_price ?? 0))} – {Math.max(...variants.map(v => v.vendor_price ?? 0))}g</span></p>
                    <p className="text-white/50">Adventure pts: <span className="text-white">{Math.min(...variants.map(v => v.adventure_points ?? 0))} – {Math.max(...variants.map(v => v.adventure_points ?? 0))}</span></p>
                    <p className="text-white/50">Patch: <span className="text-white">{detail.patch_name || detail.patch || '-'}</span></p>
                    <p className="text-white/50 col-span-2">Archetype: <span className="text-white/70 font-mono text-xs">{detail.archetype || selected}</span></p>
                  </div>
                )}

                <div className="pt-4 border-t border-white/10">
                  <p className="text-white/50 text-sm">Estimated market value</p>
                  <p className={`text-sm capitalize mb-1 ${confidenceColor(priceCheck.valuation?.confidence)}`}>{priceCheck.valuation?.confidence} confidence</p>
                  <p className="text-yellow-300 text-5xl font-bold mb-3">{fmt(priceCheck.valuation?.fair_value)}</p>
                  <p className="text-white/50 text-sm mb-1">Typical range</p>
                  <p className="text-white text-xl font-bold mb-3">{fmt(priceCheck.valuation?.low)} – {fmt(priceCheck.valuation?.high)}</p>
                  {confLabel(priceCheck.valuation?.confidence) && <p className="text-white/60 text-sm">◆ {confLabel(priceCheck.valuation?.confidence)}</p>}
                </div>
                <div className="mt-5 pt-4 border-t border-white/10">
                  <p className="text-white/50 text-xs uppercase mb-2">Listing strategy — useful targets for this exact roll</p>
                  <div className="flex flex-wrap gap-x-8 gap-y-3">
                    <div><p className="text-white/50 text-xs">Sell quickly</p><p className="text-green-300 text-xl font-bold">{fmt(priceCheck.valuation?.quick_list)}</p></div>
                    <div><p className="text-white/50 text-xs" title="Cheapest live listing among the close copies below">Cheapest close listing</p><p className="text-white text-xl font-bold">{fmt(cheapestClose ?? priceCheck.valuation?.lowest_ask)}</p></div>
                    <div><p className="text-white/50 text-xs">Ceiling</p><p className="text-white text-xl font-bold">{fmt(priceCheck.valuation?.highest_reasonable_ask)}</p></div>
                  </div>
                </div>
              </div>

              {/* Roll quality */}
              {rollDetails.length > 0 && (
                <div className="bb-panel rounded-2xl p-6 shadow-2xl">
                  <p className="text-white/50 text-xs uppercase mb-1">Roll quality — item-specific market quality</p>
                  <p className="text-white text-3xl font-bold mb-4">{rollQuality}<span className="text-white/40 text-lg"> / 100</span></p>
                  <div className="space-y-2">
                    {rollDetails.map((r: any, i: number) => (
                      <div key={i} className="flex items-center gap-3 text-sm">
                        <span className="text-white/90">{r.formatted_value || `${r.value > 0 ? '+' : ''}${r.value}`} <span className="text-white/70">{r.label}</span></span>
                        <span className="text-white/40 text-xs">{r.min}–{r.max}{r.percentage ? '%' : ''} possible</span>
                        <span className="text-white/60 text-xs ml-auto">{r.pct}% roll</span>
                        <span className="text-white/30">·</span>
                        <span className={`font-bold ${gradeColor(r.grade)}`}>{r.grade}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Upgrade paths */}
              {priceCheck.upgrades?.plans?.length > 0 && (
                <div className="bb-panel rounded-2xl p-6 shadow-2xl">
                  <h3 className="text-white font-bold mb-1">Upgrade paths</h3>
                  <p className="text-white/40 text-xs mb-4">Best value at maximum gem rolls</p>
                  {priceCheck.upgrades.plans.map((plan: any, i: number) => (
                    <div key={i} className="mb-4 last:mb-0 border-b border-white/10 last:border-0 pb-4 last:pb-0">
                      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm mb-2">
                        <span className="text-white font-bold">{plan.sockets} gem{plan.sockets > 1 ? 's' : ''}</span>
                        <span className="text-white/70">New value <span className="text-yellow-300 font-bold">{fmt(plan.projected_value)}</span></span>
                        <span className="text-white/50">· <span className="text-white">{fmt(plan.socket_fee)}</span> fee</span>
                        <span className={`font-bold ${plan.net_uplift >= 0 ? 'text-green-300' : 'text-red-400'}`}>{plan.net_uplift >= 0 ? '+' : ''}{fmt(plan.net_uplift)}</span>
                      </div>
                      <div className="space-y-1">
                        {plan.changes?.map((c: any, j: number) => (
                          <p key={j} className="text-xs text-white/60 flex items-center gap-2">
                            {c.gem_icon_url && <img src={c.gem_icon_url} className="w-4 h-4" alt="" />}
                            {c.replace_label ? <>Replace <span className="text-white/80">{c.replace_label}</span> → With <span className="text-sky-300">{c.new_label}</span></> : <>Add <span className="text-sky-300">{c.new_label}</span></>}
                          </p>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Market evidence */}
              {evidence.length > 0 && (
                <div className="bb-panel rounded-2xl p-4 shadow-2xl">
                  <h3 className="text-white font-bold mb-3">Market Evidence</h3>
                  <div className="space-y-3">
                    {evidence.map((s: any) => (
                      <div key={`${s.kind}-${s.listing_id}`} className="bg-white/5 border border-white/10 rounded p-3 flex gap-4">
                        <div className="w-28 shrink-0 flex flex-col gap-1">
                          <span className={`text-xs font-bold uppercase ${s.kind === 'Sold' ? 'text-green-400' : 'text-sky-300'}`}>{s.kind}</span>
                          {s.time && <span className="text-white/50 text-xs">{timeAgo(s.time)}</span>}
                          <span className="text-white/80 text-sm font-bold">{Math.round(s.similarity || 0)}% similar</span>
                          <span className="text-yellow-300 font-bold">{fmt(s.price)}g</span>
                        </div>
                        <div className="flex-1 space-y-0.5">
                          {(s.attributes || []).filter((a: any) => (a.slot ? a.slot === 'secondary' : true) && secondaryIds.has((a.attribute_id || '').replace(/^id\.attribute\./, ''))).map((a: any, i: number) => {
                            const slug = (a.attribute_id || '').replace(/^id\.attribute\./, '');
                            const checkedAttr = checked.get(slug);
                            let icon = comparing ? '×' : '·', color = comparing ? 'text-red-400' : 'text-white/40', note = comparing ? 'Not on your item' : '';
                            if (checkedAttr && checkedAttr.value === a.value) { icon = '✓'; color = 'text-green-400'; note = 'Exact stat and value'; }
                            else if (checkedAttr) { icon = '~'; color = 'text-yellow-300'; note = `yours: ${checkedAttr.formatted}`; }
                            return (
                              <div key={i} className="flex items-center gap-2 text-sm">
                                <span className={`w-4 text-center font-bold ${color}`}>{icon}</span>
                                <span className="text-white/90">{a.formatted_value || a.value} <span className="text-white/70">{a.label}</span></span>
                                <span className="text-white/40 text-xs">{note}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ============ ITEM DATABASE ============ */}
        {detail && !loading && (
          <div className="space-y-4">

            {/* Attribute tables for the selected rarity */}
            <div className="grid md:grid-cols-2 gap-4">
              <div className="bb-panel rounded-2xl p-4 shadow-2xl">
                <h3 className="text-white font-bold mb-2">Primary Attributes <span className={`text-xs capitalize ${rarityColor}`}>({rarity})</span></h3>
                <table className="w-full text-sm">
                  <tbody>
                    {(detail.primary_attributes || []).map((a: any) => (
                      <tr key={a.attribute} className="border-b border-white/5">
                        <td className="py-1.5 text-white/90 capitalize">{a.attribute.replace(/_/g, ' ')}</td>
                        <td className="py-1.5 text-white/80">{a.min === a.max ? a.min : `${a.min} – ${a.max}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="bb-panel rounded-2xl p-4 shadow-2xl">
                <h3 className="text-white font-bold mb-2">Secondary Pool <span className={`text-xs capitalize ${rarityColor}`}>({rarity} · {numSecondary} slots)</span></h3>
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-white/20 text-white/50 text-xs">
                        <th className="text-left py-1">Attribute</th>
                        <th className="text-left py-1">Market</th>
                        <th className="text-left py-1">Range</th>
                        <th className="text-left py-1">Gem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.secondary_attributes || []).map((a: any) => {
                        const model = availAttrs.find((x: any) => String(x.attribute_id).replace(/^id\.attribute\./, '') === String(a.attribute))?.model;
                        return (
                          <tr key={a.attribute} className="border-b border-white/5">
                            <td className="py-1 text-white/90 capitalize">{String(a.attribute).replace(/_/g, ' ')}</td>
                            <td className="py-1">{model?.grade ? <span className={`font-bold ${GRADE_COLORS[model.grade] || 'text-white/60'}`}>{model.grade}</span> : <span className="text-white/30">-</span>}{model?.market_score != null && <span className="text-white/40 text-xs ml-1">{model.market_score}</span>}</td>
                            <td className="py-1 text-white/80">{a.min === a.max ? a.min : `${a.min} – ${a.max}`}</td>
                            <td className="py-1 text-sky-300">{a.enchanted_min === a.enchanted_max ? a.enchanted_min : `${a.enchanted_min} – ${a.enchanted_max}`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Price history for this rarity */}
            {history.length > 0 && (
              <div className="bb-panel rounded-2xl p-4 shadow-2xl">
                <div className="flex items-center justify-between mb-1 flex-wrap gap-2">
                  <h3 className="text-white font-bold">Sale Price History <span className={`text-xs capitalize ${rarityColor}`}>({rarity})</span></h3>
                  <div className="flex gap-1">
                    {(['1h', '24h', '7d', '30d', '90d', '1y'] as const).map(t => (
                      <button key={t} onClick={() => setTimeRange(t)} className={`px-2.5 py-1 rounded text-xs font-bold border ${timeRange === t ? 'bg-yellow-500/20 border-yellow-400/60 text-yellow-300' : 'bg-white/5 border-white/20 text-white/60 hover:bg-white/10'}`}>{t.toUpperCase()}</button>
                    ))}
                  </div>
                  <div className="flex gap-3 text-xs">
                    <span className="flex items-center gap-1 capitalize" style={{ color: chartColor }}><span className="w-2.5 h-2.5 inline-block rounded-sm" style={{ background: chartColor }} />Avg price</span>
                    <span className="flex items-center gap-1 text-white/50"><span className="w-2.5 h-2.5 inline-block rounded-sm" style={{ background: chartColor, opacity: 0.25 }} />Min–max band</span>
                  </div>
                </div>
                <PriceChart
                  times={history.map(b => b.t)}
                  avg={history.map(b => b.avg)}
                  min={history.map(b => b.min)}
                  max={history.map(b => b.max)}
                  volume={history.map(b => b.volume)}
                  color={chartColor}
                  timeRange={timeRange}
                  sales={listings
                    .filter((l: any) => (l.listing_state === 'missing' || l.listing_state === 'sold') && l.price != null)
                    .map((l: any) => ({ t: new Date(l.sold_at || l.updated_at || l.created_at).getTime(), price: l.price }))}
                />

                {/* Sales volume */}
                <p className="text-white/50 text-xs mt-4 mb-1">Sales volume</p>
                <div className="flex gap-3 text-xs mb-1">
                  <span className="flex items-center gap-1 capitalize" style={{ color: chartColor }}><span className="w-2.5 h-2.5 inline-block rounded-sm" style={{ background: chartColor }} />{rarity}</span>
                </div>
                {(() => {
                  const YW = 52, XH = 22, W = 740, H = 200;
                  const plotW = W - YW - 10, plotH = H - XH - 12;
                  const xOf = (i: number) => YW + (i / Math.max(1, history.length - 1)) * plotW;
                  const maxVol = Math.max(700, ...history.map(b => b.volume));
                  // Keep ~12 ticks max regardless of scale
                  const volStep = Math.max(50, Math.ceil(maxVol / 12 / 50) * 50);
                  const volY = (v: number) => 12 + (1 - v / maxVol) * plotH;
                  const volTicks = Array.from({ length: Math.floor(maxVol / volStep) + 1 }, (_, i) => i * volStep);
                  const labelEvery = Math.max(1, Math.ceil(history.length / 6));
                  const fmtT = (t: string) => {
                    const d = parseT(t);
                    return timeRange === '1h' || timeRange === '24h'
                      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
                  };
                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-52 mb-4">
                      {volTicks.map(v => (
                        <g key={v}>
                          <line x1={YW} x2={W - 8} y1={volY(v)} y2={volY(v)} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                          <text x={YW - 6} y={volY(v) + 3} textAnchor="end" fontSize="9" fill="rgba(255,255,255,0.4)">{v}</text>
                        </g>
                      ))}
                      {history.map((b, i) => {
                        if (!b.volume) return null;
                        const bw = Math.min(28, Math.max(1.5, plotW / history.length - 2));
                        return <rect key={i} x={xOf(i) - bw / 2} y={volY(b.volume)} width={bw} height={12 + plotH - volY(b.volume)} fill={chartColor} opacity="0.75" rx="1" />;
                      })}
                      {history.map((b, i) => i % labelEvery === 0 ? (
                        <text key={`lbl${i}`} x={xOf(i)} y={H - 4} textAnchor="middle" fontSize="9" fill="rgba(255,255,255,0.4)">{fmtT(b.t)}</text>
                      ) : null)}
                    </svg>
                  );
                })()}

                {/* Price distribution — current listings */}
                {(() => {
                  const prices = listings.map(l => l.price).filter(p => p != null && p > 0).sort((a, b) => a - b);
                  if (!prices.length) return null;
                  const YW = 52, XH = 22, W = 740, H = 200;
                  const plotW = W - YW - 10, plotH = H - XH - 12;
                  const BUCKETS = 20;
                  const pMin = prices[0], pMax = prices[prices.length - 1];
                  const step = Math.max(1, Math.ceil((pMax - pMin) / BUCKETS));
                  const hist: { lo: number; count: number }[] = [];
                  for (let i = 0; i < BUCKETS; i++) hist.push({ lo: pMin + i * step, count: 0 });
                  for (const p of prices) hist[Math.min(BUCKETS - 1, Math.floor((p - pMin) / step))].count++;
                  const maxHist = Math.max(7, ...hist.map(h => h.count));
                  const yTicks = Array.from({ length: maxHist + 1 }, (_, i) => i);
                  return (
                    <>
                      <p className="text-white/50 text-xs mb-1">Price distribution — current listings</p>
                      <div className="flex gap-3 mb-1">
                        <span className="flex items-center gap-1 text-xs text-yellow-300"><span className="w-2.5 h-2.5 inline-block rounded-sm bg-yellow-400" />Listings</span>
                      </div>
                      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-52 mb-1">
                        {yTicks.map(v => (
                          <g key={v}>
                            <line x1={YW} x2={W - 8} y1={12 + plotH - (v / maxHist) * plotH} y2={12 + plotH - (v / maxHist) * plotH} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                            <text x={YW - 6} y={12 + plotH - (v / maxHist) * plotH + 3} textAnchor="end" fontSize="9" fill="rgba(255,255,255,0.4)">{v}</text>
                          </g>
                        ))}
                        {hist.map((b, i) => {
                          const bw = plotW / BUCKETS;
                          const h = (Math.min(b.count, maxHist) / maxHist) * plotH;
                          return <rect key={i} x={YW + i * bw} y={12 + plotH - h} width={bw - 1.5} height={h} fill="#facc15" opacity={b.count ? 0.8 : 0.15} rx="1.5" />;
                        })}
                        {[0, 4, 9, 14, 19].map(i => (
                          <text key={`xl${i}`} x={YW + i * (plotW / BUCKETS)} y={H - 4} fontSize="9" fill="rgba(255,255,255,0.4)">{compact(hist[i]?.lo || 0)}</text>
                        ))}
                      </svg>
                    </>
                  );
                })()}
              </div>
            )}

            {/* Sources + live listings */}
            <div className="grid md:grid-cols-2 gap-4">
              {sources && (sources.drops?.length > 0 || sources.containers?.length > 0 || sources.merchants?.length > 0) && (
                <div className="bb-panel rounded-2xl p-4 shadow-2xl space-y-3">
                  {sources.drops?.length > 0 && (
                    <div>
                      <h4 className="text-white font-bold text-sm mb-1">Dropped By</h4>
                      <div className="max-h-40 overflow-y-auto space-y-1">
                        {sources.drops.slice(0, 12).map((d: any, i: number) => (
                          <div key={i} className="flex justify-between text-sm"><span className="text-white/80">{d.name || d.monster_id}</span><span className="text-yellow-300/80 text-xs">{(d.drop_rate * 100).toFixed(2)}%</span></div>
                        ))}
                      </div>
                    </div>
                  )}
                  {sources.containers?.length > 0 && (
                    <div>
                      <h4 className="text-white font-bold text-sm mb-1">Found In</h4>
                      <div className="max-h-40 overflow-y-auto space-y-1">
                        {sources.containers.slice(0, 12).map((c: any, i: number) => (
                          <div key={i} className="flex justify-between text-sm"><span className="text-white/80">{c.name || c.container_id}</span><span className="text-yellow-300/80 text-xs">{(c.drop_rate * 100).toFixed(2)}%</span></div>
                        ))}
                      </div>
                    </div>
                  )}
                  {sources.merchants?.length > 0 && (
                    <div>
                      <h4 className="text-white font-bold text-sm mb-1">Sold By</h4>
                      <div className="max-h-40 overflow-y-auto space-y-1">
                        {sources.merchants.slice(0, 12).map((m: any, i: number) => (
                          <div key={i} className="flex justify-between text-sm"><span className="text-white/80">{m.name || m.merchant_id}</span><span className="text-yellow-300/80 text-xs">{(m.costs || []).map((c: any) => `${c.amount}× ${c.name}`).join(', ')}</span></div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
              {listings.length > 0 && (
                <div className="bb-panel rounded-2xl p-4 shadow-2xl">
                  <h4 className="text-white font-bold text-sm mb-2">Recent Listings <span className={`text-xs capitalize ${rarityColor}`}>({rarity})</span></h4>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto">
                    {listings.map((l: any) => {
                      const sold = l.listing_state === 'missing' || l.listing_state === 'sold';
                      return (
                        <div
                          key={l.id}
                          className="flex justify-between items-center bg-white/5 border border-white/10 rounded px-3 py-1.5 text-sm hover:bg-white/10 cursor-default"
                          onMouseEnter={(e) => {
                            if (isScrolling()) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            setListingTip({ x: rect.left, y: rect.top, l });
                          }}
                          onMouseLeave={() => setListingTip(null)}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {l.icon_url && <img src={l.icon_url} className="w-7 h-7 object-contain shrink-0" alt="" />}
                            <span className={`capitalize text-xs ${RARITY_COLORS[l.rarity?.toLowerCase()] || 'text-white/70'}`}>{l.rarity || rarity}</span>
                            <span className={`text-[10px] font-bold uppercase px-1 rounded ${sold ? 'bg-green-500/20 text-green-400' : 'bg-sky-500/20 text-sky-300'}`}>{sold ? 'Sold' : 'Live'}</span>
                            <span className="text-white/40 text-xs">{l.created_at ? timeAgo(l.created_at) : ''}</span>
                          </div>
                          <span className="text-yellow-300 font-bold shrink-0">{fmt(l.price)}g</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Trade chat mentions */}
            {detail && (
              <div className="bb-panel rounded-2xl p-4 shadow-2xl">
                <h3 className="text-white font-bold mb-2">Trade Chat <span className="text-white/40 font-normal text-xs">recent mentions of {detail.name}</span></h3>
                {chatMsgs.length === 0 ? (
                  <p className="text-white/40 text-sm">No recent mentions</p>
                ) : (
                  <div className="divide-y divide-white/10">
                    {chatMsgs.map((msg: any) => (
                      <div key={msg.id} className="py-3 first:pt-0">
                        <div className="flex items-baseline gap-3 mb-1">
                          <span className={`text-[#d4c4a8] font-bold ${nameClass(msg.sender)}`}>{msg.sender}</span>
                          <span className="text-white/40 text-xs">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <p className="text-white/90 text-sm whitespace-pre-wrap">
                          {(() => {
                            const parts: React.ReactNode[] = [];
                            const regex = /\[([^\]]+)\]/g;
                            let last = 0, idx = 0, match: RegExpExecArray | null;
                            while ((match = regex.exec(msg.message)) !== null) {
                              if (match.index > last) parts.push(msg.message.slice(last, match.index));
                              const it = (msg.items || [])[idx++];
                              const isThis = it && (it.archetype === selected || (it.item_id || '').replace(/_\d+$/, '') === selected);
                              const info = it ? getCachedItem(it.item_id) : null;
                              if (it && !info) fetchItem(it.item_id);
                              const suffix = it?.item_id?.match(/_(\d+)$/)?.[1];
                              const itemRarity = info?.rarity?.toLowerCase() || ({ '1001': 'poor', '2001': 'common', '3001': 'uncommon', '4001': 'rare', '5001': 'epic', '6001': 'legendary', '7001': 'unique', '8001': 'artifact' } as Record<string, string>)[suffix || ''] || '';
                              parts.push(
                                <span
                                  key={`${msg.id}-${idx}`}
                                  className={`font-bold capitalize cursor-default ${RARITY_COLORS[itemRarity] || 'text-sky-300'} ${isThis ? 'underline decoration-yellow-400/60' : ''}`}
                                  onMouseEnter={(e) => {
                                    if (!it || isScrolling()) return;
                                    fetchSales(it.item_id);
                                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                    setChatTip({ x: rect.left, y: rect.top, item: it });
                                  }}
                                  onMouseLeave={() => setChatTip(null)}
                                >
                                  [{info?.name || (it ? (it.archetype || it.item_id).replace(/^id\.item\./, '').replace(/_\d+$/, '').replace(/_/g, ' ') : match[1])}]
                                </span>
                              );
                              last = match.index + match[0].length;
                            }
                            if (last < msg.message.length) parts.push(msg.message.slice(last));
                            return parts;
                          })()}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Listing hover tooltip — fixed position so it renders above the scroll box */}
      {listingTip && (() => {
        const l = listingTip.l;
        const sold = l.listing_state === 'missing' || l.listing_state === 'sold';
        const stripP = (s: string) => String(s).replace(/^(primary_|secondary_|effect_)/, '');
        const primarySlugs = new Set((detail?.primary_attributes || []).map((a: any) => stripP(a.attribute)));
        const attrs = Object.entries(l.attributes || {}) as [string, any][];
        return (
          <div
            className="fixed z-[9999] bg-[#14181f] border border-white/20 rounded px-3 py-2 shadow-2xl w-60 pointer-events-none animate-[tooltipFade_0.15s_ease-out] text-center"
            style={{ left: listingTip.x, top: listingTip.y - 8, transform: 'translateY(-100%)' }}
          >
            <p className={`font-bold capitalize ${RARITY_COLORS[l.rarity?.toLowerCase()] || 'text-white'}`}>
              {detail?.name || 'Item'}
            </p>
            {detail?.flavor && <p className="text-white/40 text-[10px] italic leading-tight mb-0.5">({detail.flavor})</p>}
            {detail?.effect && <p className="text-amber-200/90 text-[10px] leading-tight mb-0.5">{detail.effect}</p>}
            <p className={`text-[10px] font-bold uppercase mb-1 ${sold ? 'text-green-400' : 'text-sky-300'}`}>
              {sold ? 'Sold' : 'Live'} · {l.created_at ? timeAgo(l.created_at) : ''} · {fmt(l.price)}g
            </p>
            {attrs.filter(([a]) => primarySlugs.has(stripP(a))).map(([attr, val]) => (
              <p key={attr} className="text-xs text-white capitalize">
                {typeof val === 'number' && val > 0 ? '+' : ''}{String(val)} {attr.replace(/^(primary_|secondary_|effect_)/, '').replace(/_/g, ' ')}
              </p>
            ))}
            {attrs.filter(([a]) => !primarySlugs.has(stripP(a))).map(([attr, val]) => (
              <p key={attr} className="text-xs text-[#d4b45f] capitalize">
                {typeof val === 'number' && val > 0 ? '+' : ''}{String(val)} {attr.replace(/^(primary_|secondary_|effect_)/, '').replace(/_/g, ' ')}
              </p>
            ))}
            {attrs.length === 0 && <p className="text-xs text-white/40">No attribute data</p>}
          </div>
        );
      })()}

      {/* Trade chat item tooltip — same style as listing tooltip */}
      {chatTip && (() => {
        const it = chatTip.item;
        const info = getCachedItem(it.item_id);
        const stripP = (s: string) => String(s).replace(/^(primary_|secondary_|effect_)/, '');
        const primarySlugs = new Set((info?.primary_attributes || []).map((a: any) => stripP(a.attribute)));
        const itemRarity = info?.rarity?.toLowerCase() || '';
        const fmtVal = (v: any) => `${typeof v === 'number' && v > 0 ? '+' : ''}${v}`;
        const primaries = (it.primary_attributes || []).filter((a: any) => primarySlugs.size === 0 || primarySlugs.has(stripP(a.attribute)));
        const secondaries = it.secondary_attributes || [];
        return (
          <div
            className="fixed z-[9999] bg-[#14181f] border border-white/20 rounded px-3 py-2 shadow-2xl w-60 pointer-events-none animate-[tooltipFade_0.15s_ease-out] text-center"
            style={{ left: chatTip.x, top: chatTip.y - 8, transform: 'translateY(-100%)' }}
          >
            <p className={`font-bold capitalize ${RARITY_COLORS[itemRarity] || 'text-white'}`}>
              {info?.name || (it.archetype || it.item_id).replace(/^id\.item\./, '').replace(/_\d+$/, '').replace(/_/g, ' ')}
            </p>
            {info?.flavor && <p className="text-white/40 text-[10px] italic leading-tight mb-0.5">({info.flavor})</p>}
            {info?.effect && <p className="text-amber-200/90 text-[10px] leading-tight mb-0.5">{info.effect}</p>}
            {primaries.map((a: any, i: number) => (
              <p key={`p${i}`} className="text-xs text-white capitalize">{fmtVal(a.value)} {stripP(a.attribute).replace(/_/g, ' ')}</p>
            ))}
            {secondaries.map((a: any, i: number) => (
              <p key={`s${i}`} className="text-xs text-[#d4b45f] capitalize">{fmtVal(a.value)} {stripP(a.attribute).replace(/_/g, ' ')}</p>
            ))}
            {primaries.length === 0 && secondaries.length === 0 && !info && <div className="flex justify-center py-1"><Loader size={20} /></div>}
            {(() => {
              const sales = getCachedSales(it.item_id);
              return sales && sales.length >= 2 ? (
                <>
                  <p className="text-white/40 text-[10px] mt-1">{sales.length} recent sales</p>
                  <Sparkline data={sales} />
                </>
              ) : null;
            })()}
          </div>
        );
      })()}
    </div>
  );
}
