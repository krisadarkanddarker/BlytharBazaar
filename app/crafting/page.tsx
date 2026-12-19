'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Header from '../components/Header';
import LoadError from '../components/LoadError';
import {
  loadCraftCatalog, craftCosts, recipeProfit, marketInfo, loadMarketPrices,
  catalogItemIds, cachedMarketMaps, cachedMarketInfos,
  craftTree, rarityFromId, type CraftNode,
  loadWatchedCrafts, saveWatchedCrafts, loadCraftHistory, pushCraftHistory, syncCraftWatches,
  type Recipe, type Profit, type CostMaps, type MarketInfo,
} from '../lib/crafting';
import { useEscape } from '../lib/useEscape';

/* eslint-disable @typescript-eslint/no-explicit-any */

const inputCls = 'px-3 py-2 bg-[#0a1610] border border-[#e8c35a]/40 rounded-lg text-sm text-[#f3ead2] placeholder-white/30 focus:outline-none focus:border-[#e8c35a]';
const chip = (active: boolean) =>
  `px-3 py-1 rounded-full text-xs font-bold border transition-colors ${active ? 'bg-[#e8c35a] text-[#14110a] border-[#e8c35a]' : 'bg-white/5 border-white/15 text-white/70 hover:border-white/30'}`;
const SRC_LABEL: Record<string, string> = { market: 'market', merchant: 'merchant', craft: 'craftable', gold: 'currency' };
const RARITY_TEXT: Record<string, string> = {
  poor: '#6b7280', common: '#d1d5db', uncommon: '#86efac', rare: '#7dd3fc',
  epic: '#c4b5fd', legendary: '#fdba74', unique: '#fde047', artifact: '#f87171',
};
// Craft result ids carry a rarity suffix ("..._4001" = rare); strip only the
// known codes so genuinely different items never merge.
const archOf = (itemId: string) => itemId.replace(/_(1001|2001|3001|4001|5001|6001|7001|8001)$/, '');
const rarOf = (itemId: string, infos?: Map<string, MarketInfo>) =>
  rarityFromId(itemId) || infos?.get(itemId)?.rarity;

type Catalog = NonNullable<Awaited<ReturnType<typeof loadCraftCatalog>>>;

function useCatalog() {
  const [cat, setCat] = useState<Catalog | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let dead = false;
    loadCraftCatalog().then(c => { if (!dead) setCat(c); }).catch(e => { if (!dead) setErr(e.message); });
    return () => { dead = true; };
  }, []);
  return { cat, err };
}

// Shared market-price state: ids -> MarketInfo, with bulk loading + progress.
// `merged` folds in every price ever cached locally so craft-cost recursion
// sees the full picture, not just this view's ids.
function useMarket(ids: string[] | null) {
  const [infos, setInfos] = useState<Map<string, MarketInfo>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const wanted = useRef('');
  useEffect(() => {
    if (!ids?.length) return;
    const key = ids.join(',');
    if (key === wanted.current) return;
    wanted.current = key;
    let dead = false;
    loadMarketPrices(ids, (d, t, partial) => {
      if (dead) return;
      setInfos(partial);
      setProgress(t > 0 ? { done: d, total: t } : null);
    })
      .then(m => { if (!dead) { setInfos(m); setProgress(null); } })
      .catch(() => { if (!dead) setProgress(null); });
    return () => { dead = true; };
  }, [ids]);
  const merged = useMemo(() => {
    const cm = cachedMarketMaps();
    // Fresh infos win over possibly-stale cache entries.
    for (const [id, i] of infos) {
      const c = i.fair ?? i.ask;
      if (c != null) cm.cost.set(id, c);
      const f = i.fair ?? i.ask;
      if (f != null) cm.fair.set(id, f);
    }
    return cm;
  }, [infos]);
  return { infos, progress, costMap: merged.cost, fairMap: merged.fair };
}

// ---------- craft detail (crafting line tree) ----------

const CONF_COLOR: Record<string, string> = { low: '#f87171', medium: '#e8c35a', high: '#6fcf8a' };

function CraftNodeRow({ node, depth }: { node: CraftNode; depth: number }) {
  const total = node.unit != null ? node.unit * node.qty : null;
  const craftTotal = node.craftCost != null ? node.craftCost * node.qty : null;
  const buyTotal = node.buyCost != null ? node.buyCost * node.qty : null;
  const cheaper = craftTotal != null && buyTotal != null ? (craftTotal <= buyTotal ? 'craft' : 'buy') : null;
  return (
    <div>
      <div className="flex items-center gap-2 px-2 py-1 rounded hover:bg-white/5" style={{ marginLeft: depth * 18 }}>
        {node.icon && <img src={node.icon} alt="" className="w-6 h-6 object-contain shrink-0" />}
        <span className="text-sm text-[#f3ecd0] flex-1 min-w-0 truncate">
          {node.name}{node.qty !== 1 ? <span className="text-white/40"> ×{node.qty}</span> : null}
        </span>
        <span className="text-xs text-white/50 tabular-nums shrink-0">
          {node.src === 'craft' && craftTotal != null ? `craft ~${Math.round(craftTotal)}g` : total != null ? `~${Math.round(total)}g` : 'price?'}
        </span>
        {node.src && <span className="text-[10px] px-1.5 py-0.5 rounded border border-white/15 text-white/45 shrink-0">{SRC_LABEL[node.src] || node.src}</span>}
      </div>
      {node.children.length === 0 && craftTotal != null && buyTotal != null && Math.abs(craftTotal - buyTotal) > 1 && (
        <p className="text-[10px] text-white/35 px-2" style={{ marginLeft: depth * 18 + 8 }}>
          {cheaper === 'craft' ? `crafting ~${Math.round(craftTotal)}g beats buying ~${Math.round(buyTotal)}g` : `buying ~${Math.round(buyTotal)}g beats crafting ~${Math.round(craftTotal)}g`}
        </p>
      )}
      {node.children.map((c, i) => <CraftNodeRow key={c.itemId + i} node={c} depth={depth + 1} />)}
    </div>
  );
}

function CraftDetail({ cat, costs, market, infos, recipe, profit, onClose }: {
  cat: Catalog;
  costs: CostMaps;
  market: Map<string, number>;
  infos: Map<string, MarketInfo>;
  recipe: Recipe;
  profit: Profit | null;
  onClose: () => void;
}) {
  useEscape(true, onClose);
  const root = useMemo(
    () => craftTree(recipe.resultId, recipe.resultName, recipe.resultIcon, 1, cat, costs, market, 0, new Set(), true),
    [recipe, cat, costs, market],
  );
  const info = infos.get(recipe.resultId);
  const rar = rarOf(recipe.resultId, infos);
  const craftCost = root.craftCost ?? profit?.matCost ?? null;
  const buyAlt = root.buyCost;
  return (
    <div className="fixed inset-0 z-[9998] bg-black/75 flex items-start justify-center p-3 sm:p-6 overflow-y-auto" onClick={onClose}>
      <div className="bb-panel rounded-xl w-full max-w-2xl my-4 p-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-3 min-w-0">
            {recipe.resultIcon && <img src={recipe.resultIcon} alt="" className="w-12 h-12 object-contain" />}
            <div className="min-w-0">
              <h3 className="text-[#f3ecd0] font-bold text-xl truncate capitalize" style={{ fontFamily: 'Cinzel, serif', color: RARITY_TEXT[rar || ''] || '#f3ecd0' }}>{recipe.resultName}</h3>
              <p className="text-xs text-white/50">Crafted at <b className="text-[#e8c35a]">{recipe.merchantName}</b>{rar ? ` · ${rar}` : ''}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-white/50 hover:text-white text-2xl leading-none" aria-label="Close">×</button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-center">
          <div className="rounded-lg bg-white/5 py-2"><p className="text-[10px] uppercase tracking-wider text-white/40">Craft cost</p><p className="text-[#f3ecd0] font-bold tabular-nums">{craftCost != null ? `~${Math.round(craftCost)}g` : '—'}</p></div>
          <div className="rounded-lg bg-white/5 py-2"><p className="text-[10px] uppercase tracking-wider text-white/40">Median value</p><p className="text-[#f3ecd0] font-bold tabular-nums">{profit?.revenue ? `~${Math.round(profit.revenue)}g` : '—'}</p></div>
          <div className="rounded-lg bg-white/5 py-2"><p className="text-[10px] uppercase tracking-wider text-white/40">Profit</p>
            <p className={`font-bold tabular-nums ${profit && profit.profit > 0 ? 'text-green-400' : profit && profit.profit < 0 ? 'text-red-400' : 'text-yellow-300'}`}>{profit && craftCost != null ? `${profit.profit > 0 ? '+' : ''}${Math.round(profit.profit)}g` : '—'}</p></div>
          <div className="rounded-lg bg-white/5 py-2"><p className="text-[10px] uppercase tracking-wider text-white/40">Confidence</p>
            <p className="font-bold capitalize" style={{ color: CONF_COLOR[profit?.confidence || ''] || '#9ca3af' }}>{profit?.confidence || '—'}</p></div>
        </div>

        {info && (
          <p className="text-[11px] text-white/45 mb-3">
            Median estimate {info.low != null && info.high != null ? `${Math.round(info.low)}–${Math.round(info.high)}g range · ` : ''}
            {info.sample != null ? `${info.sample} comparable sale${info.sample === 1 ? '' : 's'}` : ''}
            {info.basis ? ` · ${String(info.basis).replace(/_/g, ' ')}` : ''}
            {buyAlt != null ? ` · avg buy ~${Math.round(buyAlt)}g` : ''}
          </p>
        )}
        {buyAlt != null && craftCost != null && (
          <p className="text-xs text-white/60 mb-3">
            {buyAlt <= craftCost
              ? <>Buying this outright (~{Math.round(buyAlt)}g) is <b className="text-green-400">cheaper than crafting</b> (~{Math.round(craftCost)}g).</>
              : <>Crafting (~{Math.round(craftCost)}g) beats buying (~{Math.round(buyAlt)}g) by <b className="text-green-400">{Math.round(buyAlt - craftCost)}g</b>.</>}
          </p>
        )}

        <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-1">Crafting line</p>
        <div className="rounded-lg border border-white/10 bg-white/[0.02] py-1">
          <CraftNodeRow node={root} depth={0} />
        </div>
        <p className="text-[10px] text-white/35 mt-2">Costs use the cheapest source per material — market ask, merchant price, or crafting it yourself. Crafted gear sells by rolls, so treat the median as a guide, not a guarantee.</p>
      </div>
    </div>
  );
}

// ---------- calculator ----------

function Calculator({ cat }: { cat: Catalog }) {
  const [q, setQ] = useState('');
  const [arch, setArch] = useState('');
  const [selKey, setSelKey] = useState('');
  const [showLine, setShowLine] = useState(false);
  const group = useMemo(() => (arch ? cat.recipes.filter(r => archOf(r.resultId) === arch) : []), [cat, arch]);
  // Price the transitive closure: a craftable material's own materials count too
  // (ore inside the ingot inside the gauntlet), or deep chains show "price?".
  const ids = useMemo(() => {
    if (!group.length) return null;
    const seen = new Set<string>();
    const queue = group.flatMap(r => [r.resultId, ...r.materials.map(m => m.itemId)]);
    while (queue.length) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const r of cat.byResult.get(id) || []) {
        for (const m of r.materials) if (!seen.has(m.itemId)) queue.push(m.itemId);
      }
    }
    return [...seen];
  }, [cat, group]);
  const { infos, costMap, fairMap } = useMarket(ids);
  // Throttle the full-catalog cost recompute to every 4s (see Scanner).
  const mapsRef = useRef({ cost: costMap, fair: fairMap });
  mapsRef.current = { cost: costMap, fair: fairMap };
  const [snap, setSnap] = useState(mapsRef.current);
  useEffect(() => {
    const t = setInterval(() => setSnap({ ...mapsRef.current }), 4000);
    return () => clearInterval(t);
  }, []);
  const costs = useMemo(() => craftCosts(cat, snap.cost), [cat, snap.cost]);

  // Search results are grouped by item archetype — rarities merge into one row.
  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    const m = new Map<string, Recipe[]>();
    for (const r of cat.recipes) {
      if (term && !r.resultName.toLowerCase().includes(term) && !r.resultId.toLowerCase().includes(term.replace(/\s+/g, '_'))) continue;
      const k = archOf(r.resultId);
      const l = m.get(k) || [];
      l.push(r);
      m.set(k, l);
    }
    return [...m.entries()]
      .map(([k, rs]) => ({ arch: k, recipes: rs, name: rs[0].resultName }))
      .slice(0, 12);
  }, [cat, q]);

  const sel = group.find(r => r.key === selKey) || group[0] || null;
  const p = useMemo(() => (sel ? recipeProfit(sel, costs, cat.prices, snap.fair, infos.get(sel.resultId)) : null), [sel, costs, cat, snap.fair, infos]);
  const info = (id: string) => infos.get(id);

  const copyList = () => {
    if (!p) return;
    const lines = p.recipe.materials.map(m => {
      const c = costs.unit.get(m.itemId);
      const avg = info(m.itemId)?.fair ?? info(m.itemId)?.ask;
      return `${m.amount}× ${m.name}${avg != null ? ` (~${Math.round(avg * m.amount)}g avg)` : c != null ? ` (~${Math.round(c * m.amount)}g)` : ''}`;
    });
    lines.push(`→ ${p.recipe.resultName} · market value ~${Math.round(p.revenue)}g`);
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => {});
  };

  return (
    <div className="grid lg:grid-cols-5 gap-4">
      <div className="lg:col-span-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a craftable item — lockpicks, potions, arrows…" className={`${inputCls} w-full mb-3`} />
        <div className="space-y-1 max-h-[520px] overflow-y-auto pr-1">
          {results.map(g => (
            <button key={g.arch} onClick={() => { setArch(g.arch); setSelKey(g.recipes[0].key); }}
              className={`w-full text-left flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors ${arch === g.arch ? 'border-[#e8c35a] bg-[#e8c35a]/10' : 'border-white/10 bg-white/[0.03] hover:border-white/25'}`}>
              {g.recipes[0].resultIcon && <img src={g.recipes[0].resultIcon} alt="" className="w-8 h-8 object-contain shrink-0" />}
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-[#f3ecd0] truncate">{g.name}</span>
                <span className="block text-[11px] text-white/40">
                  {[...new Set(g.recipes.map(r => r.merchantName))].join(', ')}
                  {g.recipes.length > 1 ? ` · ${g.recipes.length} rarities` : ''}
                </span>
              </span>
            </button>
          ))}
          {q.trim() && results.length === 0 && <p className="text-white/40 text-sm italic px-2">No recipes match.</p>}
        </div>
      </div>

      <div className="lg:col-span-3">
        {!sel && <p className="text-white/40 italic text-center py-16">Pick a recipe to see materials, cost and profit.</p>}
        {sel && p && (
          <div className="flex flex-col gap-4">
            <div className="bb-panel p-4 flex items-center gap-3">
              {sel.resultIcon && <img src={sel.resultIcon} alt="" className="w-14 h-14 object-contain" />}
              <div className="min-w-0 flex-1">
                <h3 className="text-[#f3ecd0] font-bold text-lg" style={{ fontFamily: 'Cinzel, serif' }}>{sel.resultName}</h3>
                <p className="text-xs text-white/50">Crafted at <b className="text-[#e8c35a]">{sel.merchantName}</b>{(sel.yield || 1) > 1 ? ` · makes ×${sel.yield}` : ''} · market value ~{p.revenue ? `${Math.round(p.revenue)}g` : 'unknown'}</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setShowLine(true)} className="px-3 py-1.5 rounded-lg border border-[#e6c65a]/40 text-[#e6c65a] text-xs font-bold hover:bg-[#e6c65a]/10">Crafting line</button>
                <button onClick={copyList} className="px-3 py-1.5 rounded-lg border border-[#e6c65a]/40 text-[#e6c65a] text-xs font-bold hover:bg-[#e6c65a]/10">Copy buy list</button>
              </div>
            </div>

            {group.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {group.map((r, i) => {
                  const rar = rarOf(r.resultId, infos);
                  const active = sel?.key === r.key;
                  const col = rar ? RARITY_TEXT[rar] : '#e8c35a';
                  return (
                    <button key={r.key} onClick={() => setSelKey(r.key)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border capitalize transition-colors ${active ? 'text-[#14110a]' : 'bg-white/5 border-white/15 text-white/70 hover:border-white/30'}`}
                      style={active ? { background: col, borderColor: col } : { color: col, borderColor: `${col}55` }}>
                      {rar || `variant ${i + 1}`}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="bb-panel p-4">
              <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-2">Materials</p>
              <div className="space-y-1">
                {sel.materials.map(m => {
                  const c = costs.unit.get(m.itemId);
                  const src = costs.src.get(m.itemId);
                  const mi = info(m.itemId);
                  return (
                    <div key={m.itemId} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-white/5">
                      {m.icon && <img src={m.icon} alt="" className="w-7 h-7 object-contain shrink-0" />}
                      <span className="text-sm text-[#f3ecd0] flex-1 min-w-0 truncate">{m.name} <span className="text-white/40">×{m.amount}</span></span>
                      <span className="text-xs text-white/50 tabular-nums">
                        {c != null ? `~${Math.round(c * m.amount)}g` : mi?.fair != null ? `avg ${Math.round(mi.fair * m.amount)}g` : mi?.ask != null ? `floor ${Math.round(mi.ask * m.amount)}g` : 'price?'}
                      </span>
                      {src && <span className="text-[10px] px-1.5 py-0.5 rounded border border-white/15 text-white/45">{SRC_LABEL[src] || src}</span>}
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between mt-3 pt-3 border-t border-white/10 text-sm">
                <span className="text-white/60">Total material cost</span>
                <span className="font-bold text-[#f3ecd0] tabular-nums">{p.missing.length ? 'incomplete' : `~${Math.round(p.matCost)}g`}</span>
              </div>
              {p.missing.length > 0 && (
                <p className="text-[11px] text-[#f0a35a] mt-1">Unpriced: {p.missing.map(m => m.name).join(', ')}</p>
              )}
            </div>

            <div className="bb-panel p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">Craft cost</p><p className="text-[#f3ecd0] font-bold tabular-nums">{p.missing.length ? '—' : `~${Math.round(p.matCost)}g`}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">Median value</p>
                <p className="text-[#f3ecd0] font-bold tabular-nums">{p.revenue ? `~${Math.round(p.revenue)}g` : '—'}</p>
                {p.confidence && <p className="text-[9px] capitalize" style={{ color: CONF_COLOR[p.confidence] || '#9ca3af' }}>{p.confidence}{p.sample != null ? ` · ${p.sample} sales` : ''}</p>}</div>
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">Profit / craft</p>
                <p className={`font-bold tabular-nums ${p.profit > 0 ? 'text-green-400' : p.profit < 0 ? 'text-red-400' : 'text-yellow-300'}`}>{p.missing.length ? '—' : `${p.profit > 0 ? '+' : ''}${Math.round(p.profit)}g`}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">Margin</p>
                <p className={`font-bold tabular-nums ${p.margin > 0.1 ? 'text-green-400' : p.margin < -0.1 ? 'text-red-400' : 'text-yellow-300'}`}>{p.revenue ? `${Math.round(p.margin * 100)}%` : '—'}</p></div>
            </div>

            {(() => {
              const buyPrice = cat.prices.buy.get(sel.resultId);
              const ask = info(sel.resultId)?.fair ?? info(sel.resultId)?.ask;
              if (p.missing.length) return null;
              const lines: React.ReactNode[] = [];
              if (buyPrice != null) {
                const diff = buyPrice - p.matCost;
                lines.push(<p key="m" className="text-sm text-white/60">
                  {sel.merchantName} sells this for <b className="text-[#f3ecd0]">{Math.round(buyPrice)}g</b> —{' '}
                  {diff > 0 ? <>buying it is <b className="text-green-400">{Math.round(diff)}g cheaper</b> than crafting.</> : <>crafting saves <b className="text-green-400">{Math.round(-diff)}g</b> vs merchant price.</>}
                </p>);
              }
              if (ask != null) {
                const diff = ask - p.matCost;
                lines.push(<p key="a" className="text-sm text-white/60">
                  Market average is <b className="text-[#f3ecd0]">{Math.round(ask)}g</b> —{' '}
                  {diff > 0 ? <>buying a rolled copy is <b className="text-green-400">{Math.round(diff)}g cheaper</b> than crafting.</> : <>crafting costs <b className="text-green-400">{Math.round(-diff)}g less</b> than the market average.</>}
                </p>);
              }
              return lines.length ? <>{lines}</> : null;
            })()}
          </div>
        )}
        {sel && p && showLine && (
          <CraftDetail cat={cat} costs={costs} market={snap.cost} infos={infos} recipe={sel} profit={p} onClose={() => setShowLine(false)} />
        )}
      </div>
    </div>
  );
}

// ---------- profit scanner ----------

function Sparkline({ series, w = 110, h = 26 }: { series: number[]; w?: number; h?: number }) {
  if (series.length < 2) return <span className="text-white/20 text-[10px]">new</span>;
  const min = Math.min(...series, 0), max = Math.max(...series, 0), span = max - min || 1;
  const pts = series.map((v, i) => `${(i / (series.length - 1)) * w},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(' ');
  const zero = h - 2 - ((0 - min) / span) * (h - 4);
  const color = series[series.length - 1] > 0 ? '#6fcf8a' : series[series.length - 1] < 0 ? '#f87171' : '#e8c35a';
  return (
    <svg width={w} height={h} className="shrink-0" aria-hidden="true">
      <line x1="0" y1={zero} x2={w} y2={zero} stroke="rgba(255,255,255,0.15)" strokeWidth="0.5" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" />
    </svg>
  );
}

function Scanner({ cat }: { cat: Catalog }) {
  const allIds = useMemo(() => catalogItemIds(cat), [cat]);
  const { infos, progress, costMap, fairMap } = useMarket(allIds);
  const [q, setQ] = useState('');
  const [merchant, setMerchant] = useState('');
  const [profitFilter, setProfitFilter] = useState<'all' | 'win' | 'even' | 'lose'>('all');
  const [watched, setWatched] = useState<string[]>([]);
  const [history, setHistory] = useState(loadCraftHistory);
  const [, setTick] = useState(0);

  useEffect(() => { setWatched(loadWatchedCrafts()); }, []);
  useEffect(() => {
    const h = () => { setWatched(loadWatchedCrafts()); setHistory(loadCraftHistory()); setTick(t => t + 1); };
    window.addEventListener('craft-watch-changed', h);
    window.addEventListener('storage', h);
    return () => { window.removeEventListener('craft-watch-changed', h); window.removeEventListener('storage', h); };
  }, []);

  // Snapshot the price maps every 4s — craftCosts is O(recipes×items) and the
  // market scan emits ~40 batches, so recomputing per batch would jank.
  const mapsRef = useRef({ cost: costMap, fair: fairMap });
  mapsRef.current = { cost: costMap, fair: fairMap };
  const [snap, setSnap] = useState(mapsRef.current);
  useEffect(() => {
    const t = setInterval(() => setSnap({ ...mapsRef.current }), 4000);
    return () => clearInterval(t);
  }, []);
  const costs = useMemo(() => craftCosts(cat, snap.cost), [cat, snap.cost]);
  const profits = useMemo(() => {
    // While market prices stream in, fall back to merchant buy/sell so rows
    // are never empty — market values simply take over as they arrive.
    return cat.recipes.map(r => recipeProfit(r, costs, cat.prices, snap.fair, infos.get(r.resultId)));
  }, [cat, costs, snap.fair, infos]);

  // One card per item: the same result craftable at several merchants collapses
  // to its most profitable recipe. Watch keys are item ids, not recipes.
  const bestByItem = useMemo(() => {
    const m = new Map<string, Profit>();
    for (const p of profits) {
      const cur = m.get(p.recipe.resultId);
      if (!cur || p.profit > cur.profit) m.set(p.recipe.resultId, p);
    }
    return m;
  }, [profits]);
  const merchantsOf = (itemId: string) =>
    [...new Set((cat.byResult.get(itemId) || []).map(r => r.merchantName))].sort();

  // Record history for watched crafts as profits update.
  useEffect(() => {
    for (const k of watched) {
      const p = bestByItem.get(k);
      if (p && !p.missing.length) pushCraftHistory(k, p.profit);
    }
    setHistory(loadCraftHistory());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bestByItem, watched]);

  const merchants = useMemo(() => [...new Set(cat.recipes.map(r => r.merchantName))].sort(), [cat]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    let list = [...bestByItem.values()].filter(p => !p.missing.length && p.revenue > 0);
    if (merchant) list = list.filter(p => p.recipe.merchantName === merchant || merchantsOf(p.recipe.resultId).includes(merchant));
    if (profitFilter === 'win') list = list.filter(p => p.profit > 0);
    else if (profitFilter === 'even') list = list.filter(p => p.profit === 0);
    else if (profitFilter === 'lose') list = list.filter(p => p.profit < 0);
    if (term) list = list.filter(p => p.recipe.resultName.toLowerCase().includes(term) || merchantsOf(p.recipe.resultId).some(m => m.toLowerCase().includes(term)));
    return list.sort((a, b) => b.profit - a.profit || b.margin - a.margin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bestByItem, q, merchant, profitFilter, cat]);

  const [detail, setDetail] = useState<{ recipe: Recipe; profit: Profit } | null>(null);
  const pricedCount = infos.size;
  const toggleWatch = (itemId: string) => {
    const next = watched.includes(itemId) ? watched.filter(k => k !== itemId) : [...watched, itemId];
    saveWatchedCrafts(next);
    setWatched(next);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search crafts…" className={`${inputCls} w-52`} />
        <select value={merchant} onChange={e => setMerchant(e.target.value)} className={inputCls} title="Filter by merchant">
          <option value="">All merchants</option>
          {merchants.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <div className="flex gap-1.5">
          {([['all', 'All'], ['win', 'Profitable'], ['even', 'Break-even'], ['lose', 'Losing']] as const).map(([v, l]) => (
            <button key={v} onClick={() => setProfitFilter(v)} className={chip(profitFilter === v)}>{l}</button>
          ))}
        </div>
        <span className="text-white/40 text-xs ml-auto">
          {progress ? `Pricing market values ${progress.done}/${progress.total}…` : `${pricedCount}/${allIds.length} market prices · ${rows.length} crafts`}
        </span>
      </div>
      {progress && (
        <div className="h-1 rounded-full bg-white/10 mb-4 overflow-hidden">
          <div className="h-full bg-[#6cc7d4] transition-all duration-300" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
        {rows.map(p => {
          const itemId = p.recipe.resultId;
          const hist = (history[itemId] || []).map(x => x.p);
          const profitable = p.profit > 0;
          const watchedIt = watched.includes(itemId);
          const mnames = merchantsOf(itemId);
          return (
            <div key={itemId} onClick={() => setDetail({ recipe: p.recipe, profit: p })}
              className={`bb-panel bb-card p-3 flex flex-col items-center text-center gap-1.5 relative cursor-pointer hover:border-[#e6c65a]/50 transition-colors ${watchedIt ? 'border-[#e8c35a]/60' : ''}`}>
              <button onClick={e => { e.stopPropagation(); toggleWatch(itemId); }} title={watchedIt ? 'Stop watching' : 'Watch this craft'}
                className={`absolute top-2 right-2 w-6 h-6 rounded-full border text-xs font-bold leading-none ${watchedIt ? 'bg-[#e8c35a] text-[#14110a] border-[#e8c35a]' : 'border-white/20 text-white/40 hover:border-[#e8c35a] hover:text-[#e8c35a]'}`}>
                {watchedIt ? '★' : '☆'}
              </button>
              {p.recipe.resultIcon
                ? <img src={p.recipe.resultIcon} alt="" className="w-16 h-16 object-contain icon-halo" />
                : <span className="w-16 h-16 rounded bg-white/5" />}
              {(() => {
                const rar = rarOf(itemId, infos);
                return (
                  <p className="text-sm font-bold leading-tight line-clamp-2 capitalize" style={{ color: rar ? RARITY_TEXT[rar] || '#f3ecd0' : '#f3ecd0' }}>
                    {p.recipe.resultName}{rar ? ` · ${rar}` : ''}
                  </p>
                );
              })()}
              <p className="text-[10px] text-white/40">{mnames.join(', ')}</p>
              {p.confidence && <p className="text-[9px] capitalize" style={{ color: CONF_COLOR[p.confidence] || '#9ca3af' }}>{p.confidence} confidence{p.sample != null ? ` · ${p.sample} sales` : ''}</p>}
              <Sparkline series={hist} w={104} h={22} />
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-[10px] text-white/40 tabular-nums">{Math.round(p.matCost)}g →</span>
                <span className={`text-sm font-bold tabular-nums ${profitable ? 'text-green-400' : p.profit < 0 ? 'text-red-400' : 'text-yellow-300'}`}>
                  {p.profit > 0 ? '+' : ''}{Math.round(p.profit)}g
                </span>
              </div>
              <p className={`text-[10px] font-bold ${p.margin > 0.1 ? 'text-green-400/80' : p.margin < -0.1 ? 'text-red-400/80' : 'text-yellow-300/80'}`}>{Math.round(p.margin * 100)}% margin</p>
            </div>
          );
        })}
      </div>
      {rows.length === 0 && !progress && <p className="text-white/40 italic text-center py-10">No crafts match — market prices are still loading or everything is unpriced.</p>}
      {rows.length > 0 && <p className="text-white/35 text-xs text-center mt-4">Click a card for the crafting line · ☆ watches it on the home page ticker.</p>}
      {detail && (
        <CraftDetail cat={cat} costs={costs} market={snap.cost} infos={infos} recipe={detail.recipe} profit={detail.profit} onClose={() => setDetail(null)} />
      )}
    </div>
  );
}

// ---------- page ----------

export default function Crafting() {
  const [tab, setTab] = useState<'scan' | 'calc'>('scan');
  const { cat, err } = useCatalog();
  useEffect(() => { syncCraftWatches(); }, []);
  return (
    <div className="min-h-screen p-3 sm:p-8" style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <div className="max-w-[1400px] mx-auto relative z-10">
        <Header />
        <header className="mb-6 text-center">
          <h1 className="relative inline-block text-4xl sm:text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>
            {/* "Beta" stamp, tilted above the title's left edge */}
            <span
              aria-label="Beta"
              className="absolute -top-4 -left-1 sm:-left-3 px-1.5 py-0.5 border-2 border-[#ef4444] rounded text-[#ef4444] text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.2em] leading-none select-none pointer-events-none"
              style={{ transform: 'rotate(-12deg)', fontFamily: 'Inter, system-ui, sans-serif', textShadow: 'none', background: 'rgba(0,0,0,0.35)', boxShadow: '0 0 0 1px rgba(239,68,68,0.35) inset' }}
            >
              Beta
            </span>
            Crafting
          </h1>
          <p className="text-[#6cc7d4] italic mb-4" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Every recipe, priced at market — is it worth the materials?</p>
          <div className="flex justify-center gap-2">
            <button onClick={() => setTab('scan')} className={chip(tab === 'scan')}>Profit scanner</button>
            <button onClick={() => setTab('calc')} className={chip(tab === 'calc')}>Calculator</button>
          </div>
        </header>
        {!cat && !err && <p className="text-white/50 text-center py-10">Reading the merchants' ledgers…</p>}
        {err && <LoadError compact message="The merchants didn't answer." onRetry={() => window.location.reload()} />}
        {cat && (
          <>
            {/* Both tabs stay mounted so switching doesn't lose loaded prices/state. */}
            <div className={tab === 'scan' ? '' : 'hidden'}><Scanner cat={cat} /></div>
            <div className={tab === 'calc' ? '' : 'hidden'}><Calculator cat={cat} /></div>
          </>
        )}
      </div>
    </div>
  );
}
