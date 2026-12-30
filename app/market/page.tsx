'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '../components/Header';
import Loader from '../components/Loader';
import LoadError from '../components/LoadError';
import { getCachedItem, fetchItem, subscribeCache, loadCatalog } from '../lib/itemCache';
import { isScrolling, onScrollStart } from '../lib/scrollState';
import { getMe } from '../lib/account';
import { getAccountData, putAccountData } from '../lib/accountData';

interface MarketListing {
  id: number;
  item_id: string;
  archetype?: string;
  name: string;
  rarity: string;
  price: number;
  quantity: number;
  found_by: string;
  created_at: string;
  expires_at: string;
  attributes?: Record<string, number>;
  listing_state: string;
  icon_url?: string;
  slot_type?: string;
  item_type?: string;
  loot_state?: string;
}

interface FilterState {
  itemName: string;
  rarity: string;
  itemClass: string;
  slot: string;
  type: string;
  primaryAttr: string;
  secondaryAttrs: string[];
}

const RARITIES = ['poor', 'common', 'uncommon', 'rare', 'epic', 'legendary', 'unique', 'artifact'];

const RARITY_CODES: Record<string, number> = {
  poor: 1001, common: 2001, uncommon: 3001, rare: 4001,
  epic: 5001, legendary: 6001, unique: 7001, artifact: 8001,
};
const CLASSES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];
const SLOTS = ['head', 'chest', 'hands', 'legs', 'feet', 'back', 'neck', 'ring', 'primary weapon', 'secondary weapon', 'utility'];
const TYPES = ['armor', 'weapon', 'accessory', 'utility', 'misc', 'consumable', 'gem'];

// Scrollable dropdown component
function FilterDropdown({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  const selectedLabel = options.find(o => o.value === value)?.label || value;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = search
    ? options.filter(o => o.label.toLowerCase().includes(search.toLowerCase()))
    : options;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`px-3 py-1.5 bg-white/10 border rounded text-sm flex items-center gap-1 transition-colors ${value ? 'border-yellow-400/60 text-yellow-300' : 'border-white/20 text-white/80 hover:bg-white/20'}`}
      >
        <span>{selectedLabel || label}</span>
        <svg className="w-3 h-3 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <div className="absolute z-[9999] mt-1 w-52 bg-[#14181f] border border-white/20 rounded shadow-2xl">
          {options.length > 8 && (
            <div className="p-2 border-b border-white/10">
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="w-full px-2 py-1 bg-white/10 border border-white/20 rounded text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/40"
              />
            </div>
          )}
          <div className="max-h-60 overflow-y-auto">
            <button
              onClick={() => { onChange(''); setOpen(false); setSearch(''); }}
              className="w-full px-3 py-1.5 text-left text-sm text-white/50 hover:bg-white/10"
            >
              Any
            </button>
            {filtered.map((o) => (
              <button
                key={o.value}
                onClick={() => { onChange(o.value); setOpen(false); setSearch(''); }}
                className={`w-full px-3 py-1.5 text-left text-sm hover:bg-white/10 capitalize ${value === o.value ? 'text-yellow-300 bg-white/5' : 'text-white/90'}`}
              >
                {o.label}
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="px-3 py-2 text-sm text-white/40">No matches</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Multi-select scrollable dropdown
function FilterMultiDropdown({
  label,
  options,
  values,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  values: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = search
    ? options.filter(o => o.label.toLowerCase().includes(search.toLowerCase()))
    : options;

  const toggle = (v: string) => {
    onChange(values.includes(v) ? values.filter(x => x !== v) : [...values, v]);
  };

  const selectedLabels = values.map(v => options.find(o => o.value === v)?.label || v);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`px-3 py-1.5 bg-white/10 border rounded text-sm flex items-center gap-1 transition-colors max-w-[260px] ${values.length ? 'border-yellow-400/60 text-yellow-300' : 'border-white/20 text-white/80 hover:bg-white/20'}`}
      >
        <span className="truncate">{values.length ? selectedLabels.join(', ') : label}</span>
        <svg className="w-3 h-3 opacity-60 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <div className="absolute z-[9999] mt-1 w-52 bg-[#14181f] border border-white/20 rounded shadow-2xl">
          {options.length > 8 && (
            <div className="p-2 border-b border-white/10">
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="w-full px-2 py-1 bg-white/10 border border-white/20 rounded text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/40"
              />
            </div>
          )}
          <div className="max-h-60 overflow-y-auto">
            {values.length > 0 && (
              <button
                onClick={() => { onChange([]); }}
                className="w-full px-3 py-1.5 text-left text-sm text-white/50 hover:bg-white/10"
              >
                Clear all
              </button>
            )}
            {filtered.map((o) => {
              const checked = values.includes(o.value);
              return (
                <button
                  key={o.value}
                  onClick={() => toggle(o.value)}
                  className={`w-full px-3 py-1.5 text-left text-sm hover:bg-white/10 flex items-center gap-2 ${checked ? 'text-yellow-300 bg-white/5' : 'text-white/90'}`}
                >
                  <span className={`w-3.5 h-3.5 border rounded-sm flex items-center justify-center text-[10px] ${checked ? 'border-yellow-400 bg-yellow-400/20' : 'border-white/40'}`}>
                    {checked ? '✓' : ''}
                  </span>
                  {o.label}
                </button>
              );
            })}
            {filtered.length === 0 && (
              <p className="px-3 py-2 text-sm text-white/40">No matches</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const [listings, setListings] = useState<MarketListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>({
    itemName: '', rarity: '', itemClass: '', slot: '', type: '', primaryAttr: '', secondaryAttrs: []
  });
  const [priceSort, setPriceSort] = useState<'asc' | 'desc'>('asc');
  const [showRanges, setShowRanges] = useState(false);
  const [attrRanges, setAttrRanges] = useState<Record<string, Record<string, { min: number; max: number }>>>({});
  const pendingRanges = useRef<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalListings, setTotalListings] = useState(0);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const router = useRouter();

  // Saved searches — stored on the account so they follow you across devices
  const [me, setMe] = useState<any>(undefined);
  const [savedSearches, setSavedSearches] = useState<{ name: string; qs: string }[]>([]);
  useEffect(() => {
    getMe().then(u => {
      setMe(u);
      if (u) getAccountData<{ name: string; qs: string }[]>('searches').then(d => { if (Array.isArray(d)) setSavedSearches(d); });
    });
  }, []);

  // Custom sales-history tooltip
  const [hoverTip, setHoverTip] = useState<{ x: number; y: number; itemId: string; name: string } | null>(null);

  // Some listings arrive with name = raw "id.item.x" — resolve to the real name via shared cache
  const [, forceRender] = useState(0);
  useEffect(() => subscribeCache(() => forceRender(n => n + 1)), []);
  const displayName = (l: MarketListing) =>
    (l.name || '').startsWith('id.') ? (getCachedItem(l.item_id)?.name || l.name.replace(/^id\.item\./, '').replace(/_\d+$/, '').replace(/_/g, ' ')) : l.name;
  const salesCache = useRef<Record<string, { price: number; at: string }[] | 'loading'>>({});
  const [salesData, setSalesData] = useState<Record<string, { price: number; at: string }[]>>({});
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => onScrollStart(() => { if (hoverTimer.current) clearTimeout(hoverTimer.current); setHoverTip(null); }), []);

  const fetchSalesHistory = (itemId: string) => {
    if (salesCache.current[itemId]) return;
    salesCache.current[itemId] = 'loading';
    fetch(`/api/ddb/v2/price-checks?item_id=${itemId}&locale=en`)
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        const sales = (data?.body?.similar_sales || [])
          .map((s: any) => ({ price: s.price, at: s.sold_at }))
          .filter((s: any) => s.price != null && s.at)
          .sort((a: any, b: any) => new Date(a.at).getTime() - new Date(b.at).getTime());
        salesCache.current[itemId] = sales;
        setSalesData(prev => ({ ...prev, [itemId]: sales }));
      })
      .catch(() => { salesCache.current[itemId] = []; });
  };

  // Filter option lists
  const [itemOptions, setItemOptions] = useState<{ value: string; label: string }[]>([]);
  const [attributeOptions, setAttributeOptions] = useState<{ value: string; label: string }[]>([]);
  const percentageAttrs = useRef<Set<string>>(new Set());
  const [itemSecondaryPool, setItemSecondaryPool] = useState<Set<string> | null>(null);
  const [classItems, setClassItems] = useState<Record<string, Set<string>>>({});

  // Discord WTS/WTB listings mirrored from the Skeleton Merchant bot
  interface DiscordTrade {
    id: string; kind: 'wts' | 'wtb'; discord_id: string; author: string | null;
    item: string; rarity: string | null; price: string | null; description: string | null;
    status: string; created_at: number;
  }
  const [discordTrades, setDiscordTrades] = useState<DiscordTrade[]>([]);
  const [discordTab, setDiscordTab] = useState<'wts' | 'wtb'>('wts');
  useEffect(() => {
    let alive = true;
    const load = () => fetch('/rooms/api/discord/trades')
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (alive && j?.trades) setDiscordTrades(j.trades); })
      .catch(() => {});
    load();
    const t = setInterval(load, 120000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  // Restore filters from URL params on mount (?item=...&rarity=...&class=...&slot=...&type=...&primary=...&secondary=...&sort=asc&page=2)
  const urlRestored = useRef(false);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const restored: FilterState = {
      itemName: sp.get('item') || '',
      rarity: sp.get('rarity') || '',
      itemClass: sp.get('class') || '',
      slot: sp.get('slot') || '',
      type: sp.get('type') || '',
      primaryAttr: sp.get('primary') || '',
      secondaryAttrs: sp.get('secondary') ? sp.get('secondary')!.split(',').filter(Boolean) : [],
    };
    const sortDir = sp.get('sort') === 'desc' ? 'desc' : 'asc';
    const pageNum = Math.max(1, parseInt(sp.get('page') || '1') || 1);
    setFilters(restored);
    setPriceSort(sortDir);
    setPage(pageNum);
    if (restored.itemClass) fetchClassItems(restored.itemClass);
    fetchMarketData(restored, sortDir, pageNum);
    fetchFilterOptions();
    urlRestored.current = true;
  }, []);

  // Sync filters into the URL so refresh/back preserves them
  useEffect(() => {
    if (!urlRestored.current) return;
    const sp = new URLSearchParams();
    if (filters.itemName) sp.set('item', filters.itemName);
    if (filters.rarity) sp.set('rarity', filters.rarity);
    if (filters.itemClass) sp.set('class', filters.itemClass);
    if (filters.slot) sp.set('slot', filters.slot);
    if (filters.type) sp.set('type', filters.type);
    if (filters.primaryAttr) sp.set('primary', filters.primaryAttr);
    if (filters.secondaryAttrs.length) sp.set('secondary', filters.secondaryAttrs.join(','));
    if (priceSort !== 'asc') sp.set('sort', priceSort);
    if (page !== 1) sp.set('page', String(page));
    const qs = sp.toString();
    window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
  }, [filters, priceSort, page]);

  const fetchFilterOptions = async () => {
    try {
      // All item archetypes for the Item Name dropdown (shared, cached catalog)
      const cat = await loadCatalog();
      setItemOptions(cat.map(i => ({ value: i.value, label: i.label })));

      // Fetch ALL attributes (paginated) for the Static/Random attribute dropdowns
      const allAttrs: { value: string; label: string }[] = [];
      let attrCursor: string | null = null;
      for (let page = 0; page < 10; page++) {
        const url: string = `/api/ddb/v2/attributes?limit=50&locale=en${attrCursor ? `&cursor=${encodeURIComponent(attrCursor)}` : ''}`;
        const attrRes: Response = await fetch(url);
        if (!attrRes.ok) break;
        const data: any = await attrRes.json();
        for (const a of data.body || []) {
          const slug = (a.id || '').replace(/^id\.attribute\./, '');
          if (a.is_percentage) percentageAttrs.current.add(slug);
          allAttrs.push({ value: slug, label: a.name || slug.replace(/_/g, ' ') });
        }
        const next: string | null = data.pagination?.next || null;
        if (next === attrCursor) break;
        attrCursor = next;
        if (!attrCursor) break;
      }
      setAttributeOptions(allAttrs);
    } catch (e) {
      console.error('Failed to fetch filter options:', e);
    }
  };

  // Lazily fetch which item archetypes a class can use
  const fetchClassItems = async (cls: string) => {
    if (classItems[cls]) return;
    try {
      const res = await fetch(`/api/ddb/v2/items?required_class=${cls}&archetypes=1&limit=200`);
      if (res.ok) {
        const data = await res.json();
        const set = new Set<string>((data.body || []).map((it: any) => it.archetype || it.id || ''));
        setClassItems(prev => ({ ...prev, [cls]: set }));
      }
    } catch (e) {
      console.error('Failed to fetch class items:', e);
    }
  };

  const fetchMarketData = async (f: FilterState = filters, sortDir: 'asc' | 'desc' = priceSort, pageNum: number = page) => {
    try {
      const params = new URLSearchParams({ limit: '50', sort: 'created_at:desc', locale: 'en', has_expired: 'false', listing_state: 'active', page: String(pageNum) });
      if (f.itemName) {
        // Ensure the id.item. prefix is present — the API requires it
        const val = f.itemName.startsWith('id.item.') ? f.itemName : `id.item.${f.itemName}`;
        // Values with a numeric suffix (id.item.x_4001) are item_ids; without are archetypes
        if (/_\d+$/.test(val)) {
          params.set('item_id', val);
        } else {
          params.set('archetype', val);
        }
        // When searching an item, show the 10 cheapest (toggleable to most expensive)
        params.set('sort', `price:${sortDir}`);
        params.set('limit', '10');
      }
      if (f.rarity) params.set('rarity', f.rarity);
      if (f.slot) params.set('slot_type', f.slot.replace(' ', '_'));
      // Attribute presence filters: primary ranges work server-side; the
      // market API has no secondary-stat filter (any secondary[...] param
      // returns zero results), so those are applied client-side below.
      if (f.primaryAttr) params.set(`primary[${f.primaryAttr}]`, '-9999:9999');

      const response = await fetch(`/api/ddb/v2/market?${params}`);

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();
      setTotalPages(data.pagination?.num_pages || 1);
      setTotalListings(data.pagination?.total || 0);
      let body: MarketListing[] = (data.body || []).filter((l: MarketListing) =>
        l.listing_state === 'active' && new Date(l.expires_at) > new Date()
      );

      // Client-side filters not supported by the API
      if (f.type) {
        body = body.filter(l => l.item_type?.toLowerCase() === f.type);
      }
      if (f.itemClass && classItems[f.itemClass]) {
        const allowed = classItems[f.itemClass];
        body = body.filter(l => allowed.has(l.archetype || ''));
      }
      // Secondary-stat presence filters (client-side — see note above)
      if (f.secondaryAttrs.length) {
        body = body.filter(l => {
          const attrs = (l as any).attributes || {};
          return f.secondaryAttrs.every(a => attrs[`secondary_${a}`] != null);
        });
      }

      setListings(body);
      setLoading(false);
      setLastUpdated(new Date());
      if (showRanges) {
        for (const l of body) {
          if (!attrRanges[l.item_id]) fetchAttrRanges(l.item_id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch market data');
      setLoading(false);
    }
  };

  // When an item is selected, restrict the secondary attribute filter to that
  // item's rollable pool. Clears any selected attrs that can't roll on it.
  useEffect(() => {
    if (!filters.itemName) {
      setItemSecondaryPool(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const arch = filters.itemName;
        // Get all rarity variants — the rollable pool differs per tier
        const listRes = await fetch(`/api/ddb/v2/items?archetype=${encodeURIComponent(arch)}&limit=20&locale=en`);
        if (!listRes.ok) return;
        const listData = await listRes.json();
        let ids: string[] = (listData.body || []).map((it: any) => it.id).filter(Boolean);
        // If a rarity is selected, only use that tier's pool
        if (filters.rarity && RARITY_CODES[filters.rarity]) {
          const suffix = `_${RARITY_CODES[filters.rarity]}`;
          ids = ids.filter(id => id.endsWith(suffix));
        }
        if (!ids.length) { if (!cancelled) setItemSecondaryPool(null); return; }
        const pool = new Set<string>();
        const primaries = new Set<string>();
        await Promise.all(ids.map(async (id) => {
          const itemRes = await fetch(`/api/ddb/v2/items/${id}?locale=en`);
          if (!itemRes.ok) return;
          const itemData = await itemRes.json();
          for (const a of itemData.body?.secondary_attributes || []) {
            pool.add(String(a.attribute).replace(/^(effect_|secondary_)/, ''));
          }
          // A stat that's already a primary on this item can't roll as a secondary
          for (const a of itemData.body?.primary_attributes || []) {
            primaries.add(String(a.attribute).replace(/^(effect_|primary_)/, ''));
          }
        }));
        for (const p of primaries) pool.delete(p);
        if (cancelled) return;
        setItemSecondaryPool(pool);
        // Drop selected secondary filters that can't roll on this item
        const kept = filters.secondaryAttrs.filter(a => pool.has(a));
        if (kept.length !== filters.secondaryAttrs.length) {
          const next = { ...filters, secondaryAttrs: kept };
          setFilters(next);
          setPage(1);
          fetchMarketData(next, priceSort, 1);
        }
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [filters.itemName, filters.rarity]);

  const updateFilter = (key: keyof FilterState, value: string | string[]) => {
    const next = { ...filters, [key]: value };
    setFilters(next);
    setPage(1);
    if (key === 'itemClass' && typeof value === 'string' && value) fetchClassItems(value);
    fetchMarketData(next, priceSort, 1);
  };

  const resetFilters = () => {
    const empty: FilterState = { itemName: '', rarity: '', itemClass: '', slot: '', type: '', primaryAttr: '', secondaryAttrs: [] };
    setFilters(empty);
    setPage(1);
    fetchMarketData(empty, priceSort, 1);
  };

  const applySearchQs = (qs: string) => {
    const sp = new URLSearchParams(qs);
    const f: FilterState = {
      itemName: sp.get('item') || '', rarity: sp.get('rarity') || '', itemClass: sp.get('class') || '',
      slot: sp.get('slot') || '', type: sp.get('type') || '', primaryAttr: sp.get('primary') || '',
      secondaryAttrs: sp.get('secondary') ? sp.get('secondary')!.split(',').filter(Boolean) : [],
    };
    const sort = sp.get('sort') === 'desc' ? 'desc' : 'asc';
    setFilters(f); setPriceSort(sort); setPage(1);
    if (f.itemClass) fetchClassItems(f.itemClass);
    fetchMarketData(f, sort, 1);
  };

  const saveSearch = async () => {
    const name = window.prompt('Name this search (e.g. "Cheap bows, rare+"') ;
    if (!name?.trim()) return;
    const sp = new URLSearchParams(window.location.search);
    sp.delete('page');
    const qs = sp.toString();
    const next = [...savedSearches.filter(s => s.name !== name.trim()), { name: name.trim().slice(0, 40), qs }].slice(-20);
    setSavedSearches(next);
    await putAccountData('searches', next);
  };

  const deleteSearch = async (name: string) => {
    const next = savedSearches.filter(s => s.name !== name);
    setSavedSearches(next);
    await putAccountData('searches', next);
  };

  const getRarityColor = (rarity: string) => {
    const colors: Record<string, string> = {
      poor: 'text-gray-500 border-gray-600',
      common: 'text-gray-300 border-gray-400',
      uncommon: 'text-green-300 border-green-400',
      rare: 'text-blue-300 border-blue-400',
      epic: 'text-purple-300 border-purple-400',
      legendary: 'text-orange-300 border-orange-400',
      artifact: 'text-red-400 border-red-500',
      unique: 'text-yellow-300 border-yellow-400',
    };
    return colors[rarity.toLowerCase()] || 'text-gray-300 border-gray-400';
  };

  const getRarityBg = (rarity: string) => {
    const colors: Record<string, string> = {
      poor: 'bg-gray-800/30',
      common: 'bg-gray-700/30',
      uncommon: 'bg-green-900/30',
      rare: 'bg-blue-900/30',
      epic: 'bg-purple-900/30',
      legendary: 'bg-orange-900/30',
      artifact: 'bg-red-950/40',
      unique: 'bg-yellow-900/30',
    };
    return colors[rarity.toLowerCase()] || 'bg-gray-700/30';
  };

  // Fetch secondary attribute roll ranges for an item_id (cached)
  const fetchAttrRanges = async (itemId: string) => {
    if (pendingRanges.current.has(itemId)) return;
    pendingRanges.current.add(itemId);
    try {
      const res = await fetch(`/api/ddb/v2/items/${itemId}?locale=en`);
      if (res.ok) {
        const data = await res.json();
        const body = data.body || data;
        const ranges: Record<string, { min: number; max: number }> = {};
        for (const attr of body?.primary_attributes || []) {
          ranges[`primary_${attr.attribute}`] = { min: attr.min, max: attr.max };
        }
        for (const attr of body?.secondary_attributes || []) {
          ranges[attr.attribute] = { min: attr.min, max: attr.max };
        }
        setAttrRanges(prev => ({ ...prev, [itemId]: ranges }));
      }
    } catch {
      // silently ignore — ranges just won't show
    }
  };

  const formatAttribute = (key: string, value: number) => {
    const slug = key.replace(/^(primary_|secondary_)/, '');
    const name = slug
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    const isPct = percentageAttrs.current.has(slug);
    const sign = value > 0 ? '+' : '';
    return `${sign}${value}${isPct ? '%' : ''} ${name}`;
  };

  const priceCheckUrl = (l: MarketListing) => {
    const p = new URLSearchParams();
    p.set('item', (l.archetype || l.item_id).replace(/_\d+$/, ''));
    if (l.rarity) p.set('rarity', l.rarity.toLowerCase());
    for (const [k, v] of Object.entries(l.attributes || {})) {
      if (!k.startsWith('secondary_')) continue;
      const slug = k.replace(/^secondary_/, '').replace(/^effect_/, '');
      p.set(slug, String(v));
    }
    return `/item-check?${p}`;
  };

  const formatPrice = (price: number) => {
    return price.toLocaleString();
  };

  const getExpiresIn = (expiresAt: string) => {
    const now = new Date();
    const expires = new Date(expiresAt);
    const diff = expires.getTime() - now.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h`;
    return 'Expired';
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <Loader size={48} />
          <p className="text-[#d4b45f] mt-3">Loading market data...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen p-8 relative">
        <div className="max-w-[1600px] mx-auto relative z-10">
          <Header />
          <LoadError message={error} onRetry={() => fetchMarketData()} />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen p-8 relative">

      <div className="max-w-[1600px] mx-auto relative z-10">
        <Header />
        <header className="mb-8 text-center">
          <h1 className="text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Live Market</h1>
          <p className="text-[#d4b45f]" style={{textShadow: '1px 1px 4px rgba(0,0,0,0.8)'}}>Dark and Darker Marketplace - Latest Listings</p>
          {lastUpdated && (
            <p className="text-white/40 text-xs mt-1" style={{textShadow: '1px 1px 4px rgba(0,0,0,0.8)'}}>
              Last updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </p>
          )}
        </header>

        {/* Filter Bar */}
        <div className="relative z-40 bb-panel rounded-2xl px-4 py-3 mb-6 shadow-2xl">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-white/50 text-sm whitespace-nowrap">{listings.length} listings</span>
            <FilterDropdown
              label="Item Name"
              options={itemOptions}
              value={filters.itemName}
              onChange={(v) => updateFilter('itemName', v)}
            />

            <FilterDropdown
              label="Rarity"
              options={RARITIES.map(r => ({ value: r, label: r }))}
              value={filters.rarity}
              onChange={(v) => updateFilter('rarity', v)}
            />
            <FilterDropdown
              label="Class"
              options={CLASSES.map(c => ({ value: c, label: c }))}
              value={filters.itemClass}
              onChange={(v) => updateFilter('itemClass', v)}
            />
            <FilterDropdown
              label="Slot"
              options={SLOTS.map(s => ({ value: s, label: s }))}
              value={filters.slot}
              onChange={(v) => updateFilter('slot', v)}
            />
            <FilterDropdown
              label="Type"
              options={TYPES.map(t => ({ value: t, label: t }))}
              value={filters.type}
              onChange={(v) => updateFilter('type', v)}
            />
            <FilterDropdown
              label="Static Attribute"
              options={attributeOptions}
              value={filters.primaryAttr}
              onChange={(v) => updateFilter('primaryAttr', v)}
            />
            <FilterMultiDropdown
              label="Random Attribute"
              options={itemSecondaryPool ? attributeOptions.filter(o => itemSecondaryPool.has(o.value)) : attributeOptions}
              values={filters.secondaryAttrs}
              onChange={(v) => updateFilter('secondaryAttrs', v)}
            />
            <div className="ml-auto flex items-center gap-3">
              {me && (
                <button
                  onClick={saveSearch}
                  title="Save these filters to your account"
                  className="px-4 py-1.5 bg-white/10 border border-white/20 rounded text-sm text-white font-bold hover:bg-white/20 transition-colors"
                >
                  Save search
                </button>
              )}
              <button
                onClick={resetFilters}
                className="px-4 py-1.5 bg-white/10 border border-white/20 rounded text-sm text-white font-bold hover:bg-white/20 transition-colors"
              >
                Reset Filters
              </button>
              <button
                onClick={() => fetchMarketData()}
                className="px-4 py-1.5 bg-white/10 border border-white/20 rounded text-sm text-white font-bold hover:bg-white/20 transition-colors"
              >
                Refresh
              </button>
            </div>
          </div>
          {me && savedSearches.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-white/10">
              <span className="text-white/40 text-xs">Saved:</span>
              {savedSearches.map(s => (
                <span key={s.name} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-[#e6c65a]/25 text-[#e6c65a] text-xs font-semibold">
                  <button onClick={() => applySearchQs(s.qs)} className="hover:text-white transition-colors">{s.name}</button>
                  <button onClick={() => deleteSearch(s.name)} className="text-white/40 hover:text-red-400" title="Delete">×</button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="relative z-0 bb-panel rounded-2xl overflow-x-auto shadow-2xl">
          <table className="w-full">
            <thead>
              <tr className="bg-[#07110c]/80 border-b border-[#e6c65a]/25">
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">Icon</th>
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">Item Name</th>
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">Rarity</th>
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">Slot</th>
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">Type</th>
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">
                  <span className="inline-flex items-center gap-1">
                    Static Attribute
                    <button
                      onClick={() => {
                        const next = !showRanges;
                        setShowRanges(next);
                        if (next) {
                          for (const l of listings) {
                            if (!attrRanges[l.item_id]) fetchAttrRanges(l.item_id);
                          }
                        }
                      }}
                      title={showRanges ? 'Hide attribute ranges' : 'Show attribute ranges'}
                      className={`text-sm leading-none transition-colors ${showRanges ? 'text-yellow-300' : 'text-white/50 hover:text-white'}`}
                    >
                      👁
                    </button>
                  </span>
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">
                  <span className="inline-flex items-center gap-1">
                    Random Attribute
                    <button
                      onClick={() => {
                        const next = !showRanges;
                        setShowRanges(next);
                        if (next) {
                          for (const l of listings) {
                            if (!attrRanges[l.item_id]) fetchAttrRanges(l.item_id);
                          }
                        }
                      }}
                      title={showRanges ? 'Hide attribute ranges' : 'Show attribute ranges'}
                      className={`text-sm leading-none transition-colors ${showRanges ? 'text-yellow-300' : 'text-white/50 hover:text-white'}`}
                    >
                      👁
                    </button>
                  </span>
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">Expires in</th>
                <th className="px-4 py-3 text-left text-xs font-bold text-[#e6c65a] uppercase tracking-wider">
                  <span className="inline-flex items-center gap-1">
                    Price
                    {filters.itemName && (
                      <button
                        onClick={() => {
                          const next = priceSort === 'asc' ? 'desc' : 'asc';
                          setPriceSort(next);
                          setPage(1);
                          fetchMarketData(filters, next, 1);
                        }}
                        title={priceSort === 'asc' ? 'Cheapest first — click for most expensive' : 'Most expensive first — click for cheapest'}
                        className="text-yellow-300 hover:text-yellow-200 text-sm leading-none"
                      >
                        {priceSort === 'asc' ? '↑' : '↓'}
                      </button>
                    )}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {listings.map((listing) => (
                <tr
                  key={listing.id}
                  className="hover:bg-white/10 transition-colors"
                >
                  <td className="px-4 py-4 whitespace-nowrap">
                    {listing.icon_url && (
                      <img
                        src={listing.icon_url}
                        alt={listing.name}
                        loading="lazy"
                        className={`w-12 h-12 object-contain drop-shadow-lg icon-halo icon-halo-${(listing.rarity || '').toLowerCase()}`}
                      />
                    )}
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    <a
                      href={priceCheckUrl(listing)}
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); router.push(priceCheckUrl(listing)); }}
                      onMouseEnter={(e) => {
                        if (isScrolling()) return;
                        const rect = (e.target as HTMLElement).getBoundingClientRect();
                        const itemId = listing.item_id;
                        fetchSalesHistory(itemId);
                        if ((listing.name || '').startsWith('id.')) fetchItem(itemId);
                        hoverTimer.current = setTimeout(() => {
                          setHoverTip({ x: rect.right + 8, y: rect.top, itemId, name: displayName(listing) });
                        }, 150);
                      }}
                      onMouseLeave={() => {
                        if (hoverTimer.current) clearTimeout(hoverTimer.current);
                        setHoverTip(null);
                      }}
                      className="text-white hover:text-green-300 cursor-pointer font-bold"
                    >
                      {displayName(listing)}
                    </a>
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    <span className={`px-2 py-1 text-xs font-bold uppercase rounded border-2 ${getRarityBg(listing.rarity)} ${getRarityColor(listing.rarity)}`}>
                      {listing.rarity}
                    </span>
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap text-white">
                    {listing.slot_type || '-'}
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap text-white">
                    {listing.item_type || '-'}
                  </td>
                  <td className="px-4 py-4 text-white text-sm max-w-xs whitespace-pre-line">
                    {Object.entries(listing.attributes || {})
                      .filter(([key]) => key.startsWith('primary_'))
                      .map(([key, value]) => {
                        const text = formatAttribute(key, value);
                        if (!showRanges) return text;
                        const range = attrRanges[listing.item_id]?.[key];
                        if (!range || range.min === range.max) return text;
                        const attrKey = key.replace(/^primary_/, '');
                        const isPct = percentageAttrs.current.has(attrKey);
                        const min = isPct ? range.min / 10 : range.min;
                        const max = isPct ? range.max / 10 : range.max;
                        return `${text} [${min}-${max}]`;
                      })
                      .join('\n') || '-'}
                  </td>
                  <td className="px-4 py-4 text-[#d4b45f] text-sm max-w-xs whitespace-pre-line">
                    {Object.entries(listing.attributes || {})
                      .filter(([key]) => key.startsWith('secondary_'))
                      .map(([key, value]) => {
                        const text = formatAttribute(key, value);
                        if (!showRanges) return text;
                        const attrKey = key.replace(/^secondary_/, '');
                        const range = attrRanges[listing.item_id]?.[attrKey];
                        if (!range || range.min === range.max) return text;
                        const isPct = percentageAttrs.current.has(attrKey);
                        const min = isPct ? range.min / 10 : range.min;
                        const max = isPct ? range.max / 10 : range.max;
                        return `${text} [${min}-${max}]`;
                      })
                      .join('\n') || '-'}
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap text-white">
                    {getExpiresIn(listing.expires_at)}
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    <span className="text-yellow-400 font-bold">{formatPrice(listing.price)} gold</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {listings.length === 0 && (
          <div className="text-center py-12">
            <p className="text-[#d4b45f]">No market listings found</p>
          </div>
        )}

        {filters.itemName && totalPages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-3">
            <button
              onClick={() => { const p = Math.max(1, page - 1); setPage(p); fetchMarketData(filters, priceSort, p); }}
              disabled={page <= 1}
              className="px-4 py-1.5 bg-white/10 border border-white/20 rounded text-sm text-white font-bold hover:bg-white/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              ← Prev
            </button>
            <span className="text-white/70 text-sm" style={{textShadow: '1px 1px 4px rgba(0,0,0,0.8)'}}>
              Page {page} of {totalPages} <span className="text-white/40">({totalListings} listings)</span>
            </span>
            <button
              onClick={() => { const p = Math.min(totalPages, page + 1); setPage(p); fetchMarketData(filters, priceSort, p); }}
              disabled={page >= totalPages}
              className="px-4 py-1.5 bg-white/10 border border-white/20 rounded text-sm text-white font-bold hover:bg-white/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              Next →
            </button>
          </div>
        )}

        {/* Discord WTS/WTB listings (Skeleton Merchant bot) */}
        <div className="mt-10 bb-panel rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif" }}>
              Player Trades <span className="text-sm font-normal text-white/40">via Discord</span>
            </h2>
            <div className="flex gap-2">
              {(['wts', 'wtb'] as const).map(k => (
                <button
                  key={k}
                  onClick={() => setDiscordTab(k)}
                  className={`px-4 py-1.5 rounded text-sm font-bold border transition-colors ${discordTab === k ? 'bg-[#e8c35a]/20 border-[#e8c35a]/60 text-[#e8c35a]' : 'bg-white/5 border-white/15 text-white/50 hover:text-white/80'}`}
                >
                  {k === 'wts' ? 'WTS' : 'WTB'}
                </button>
              ))}
            </div>
          </div>
          {discordTrades.filter(t => t.kind === discordTab).length === 0 ? (
            <p className="text-white/40 text-sm py-4 text-center">
              No active {discordTab === 'wts' ? 'selling' : 'buying'} posts right now — check the{' '}
              <a href="https://discord.gg/w4uUhQK3w8" target="_blank" rel="noreferrer" className="text-[#e8c35a] hover:underline">Discord</a>.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {discordTrades.filter(t => t.kind === discordTab).slice(0, 30).map(t => (
                <div key={t.id} className="bg-white/5 border border-white/10 rounded-lg px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-white font-bold text-sm leading-tight">{t.item}</p>
                    <span className={`shrink-0 text-xs font-bold px-2 py-0.5 rounded ${t.rarity ? 'bg-white/10 text-[#d4b45f]' : 'bg-white/5 text-white/30'}`}>
                      {t.rarity || 'any'}
                    </span>
                  </div>
                  {t.description && <p className="text-white/50 text-xs mt-1 line-clamp-2">{t.description}</p>}
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-[#e8c35a] font-bold text-sm">{t.price || '—'}</span>
                    <span className="text-white/40 text-xs">
                      {t.author || 'Discord user'} · {Math.max(0, Math.floor((Date.now() - t.created_at) / 60000))}m ago
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Sales history tooltip */}
      {hoverTip && (() => {
        const sales = salesData[hoverTip.itemId];
        const prices = (sales || []).map(s => s.price);
        const loading = sales === undefined;
        // Volatility = coefficient of variation of sale prices
        let volatility: number | null = null;
        if (prices.length >= 2) {
          const mean = prices.reduce((a, b) => a + b, 0) / prices.length;
          const sd = Math.sqrt(prices.reduce((a, p) => a + (p - mean) ** 2, 0) / prices.length);
          volatility = mean > 0 ? (sd / mean) * 100 : 0;
        }
        const volLabel = volatility == null ? 'No data' : volatility < 15 ? 'Stable' : volatility < 40 ? 'Moderate' : 'Volatile';
        const volColor = volatility == null ? 'text-white/50' : volatility < 15 ? 'text-green-400' : volatility < 40 ? 'text-yellow-300' : 'text-red-400';
        // Sparkline points
        const W = 200, H = 56;
        let path = '';
        if (prices.length >= 2) {
          const min = Math.min(...prices), max = Math.max(...prices);
          const span = max - min || 1;
          path = prices.map((p, i) =>
            `${i === 0 ? 'M' : 'L'}${(i / (prices.length - 1)) * W},${H - 6 - ((p - min) / span) * (H - 12)}`
          ).join(' ');
        }
        return (
          <div
            className="fixed z-[9999] w-60 bg-[#14181f] border border-white/20 rounded shadow-2xl p-3 pointer-events-none"
            style={{ left: Math.min(hoverTip.x, window.innerWidth - 260), top: hoverTip.y }}
          >
            <p className="text-white font-bold text-sm mb-1">{hoverTip.name}</p>
            {loading ? (
              <p className="text-[#d4b45f]/70 text-xs">Loading sales...</p>
            ) : prices.length === 0 ? (
              <p className="text-white/40 text-xs">No recent sales data</p>
            ) : (
              <>
                <div className="flex justify-between items-baseline mb-1">
                  <span className="text-white/50 text-xs">{prices.length} recent sales</span>
                  <span className={`text-xs font-bold ${volColor}`}>{volLabel}{volatility != null ? ` ±${volatility.toFixed(0)}%` : ''}</span>
                </div>
                {prices.length >= 2 ? (
                  <svg width={W} height={H} className="w-full">
                    <path d={path} fill="none" stroke="#facc15" strokeWidth="1.5" />
                    <circle cx={W} cy={H - 6 - ((prices[prices.length-1] - Math.min(...prices)) / (Math.max(...prices) - Math.min(...prices) || 1)) * (H - 12)} r="2.5" fill="#facc15" />
                  </svg>
                ) : (
                  <p className="text-white/40 text-xs">Only one sale recorded</p>
                )}
                <p className="text-white/40 text-xs mt-1">
                  {Math.min(...prices).toLocaleString()}g – {Math.max(...prices).toLocaleString()}g
                </p>
              </>
            )}
          </div>
        );
      })()}
    </div>
  );
}
