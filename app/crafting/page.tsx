'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Header from '../components/Header';
import LoadError from '../components/LoadError';
import {
  loadCraftCatalog, craftCosts, recipeProfit, marketValue,
  loadWatchedCrafts, saveWatchedCrafts, loadCraftHistory, pushCraftHistory,
  type Recipe, type Profit, type CostMaps,
} from '../lib/crafting';

/* eslint-disable @typescript-eslint/no-explicit-any */

const inputCls = 'px-3 py-2 bg-[#0a1610] border border-[#e8c35a]/40 rounded-lg text-sm text-[#f3ead2] placeholder-white/30 focus:outline-none focus:border-[#e8c35a]';
const chip = (active: boolean) =>
  `px-3 py-1 rounded-full text-xs font-bold border transition-colors ${active ? 'bg-[#e8c35a] text-[#14110a] border-[#e8c35a]' : 'bg-white/5 border-white/15 text-white/70 hover:border-white/30'}`;
const SRC_LABEL: Record<string, string> = { market: 'market', merchant: 'merchant', craft: 'craftable' };

function useCatalog() {
  const [cat, setCat] = useState<Awaited<ReturnType<typeof loadCraftCatalog>> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let dead = false;
    loadCraftCatalog().then(c => { if (!dead) setCat(c); }).catch(e => { if (!dead) setErr(e.message); });
    return () => { dead = true; };
  }, []);
  return { cat, err };
}

// ---------- calculator ----------

function Calculator({ cat }: { cat: NonNullable<Awaited<ReturnType<typeof loadCraftCatalog>>> }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Recipe | null>(null);
  const [market, setMarket] = useState<Map<string, number>>(new Map());
  const [costs, setCosts] = useState<CostMaps | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Base costs (merchant prices + craft recursion) computed once.
  useEffect(() => { setCosts(craftCosts(cat)); }, [cat]);

  // Lazily fill market values for this recipe's items.
  useEffect(() => {
    if (!sel || !costs) return;
    const ids = new Set<string>([sel.resultId, ...sel.materials.map(m => m.itemId)]);
    let dead = false;
    (async () => {
      const next = new Map(market);
      await Promise.all([...ids].map(async id => {
        if (next.has(id)) return;
        const v = await marketValue(id);
        if (v != null) next.set(id, v);
      }));
      if (!dead) setMarket(next);
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, costs]);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [];
    return cat.recipes
      .filter(r => r.resultName.toLowerCase().includes(term) || r.resultId.toLowerCase().includes(term.replace(/\s+/g, '_')))
      .slice(0, 12);
  }, [cat, q]);

  const p = useMemo(() => (sel && costs ? recipeProfit(sel, costs, cat.prices, market) : null), [sel, costs, cat, market]);

  const copyList = () => {
    if (!p) return;
    const lines = p.recipe.materials.map(m => {
      const c = costs?.unit.get(m.itemId);
      return `${m.amount}× ${m.name}${c != null ? ` (~${Math.round(c * m.amount)}g)` : ''}`;
    });
    lines.push(`→ ${p.recipe.resultName} @ ${p.recipe.merchantName}`);
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => {});
  };

  return (
    <div className="grid lg:grid-cols-5 gap-4">
      <div className="lg:col-span-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a craftable item — lockpicks, potions, arrows…" className={`${inputCls} w-full mb-3`} />
        <div className="space-y-1 max-h-[520px] overflow-y-auto pr-1">
          {results.map(r => (
            <button key={r.key} onClick={() => setSel(r)}
              className={`w-full text-left flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors ${sel?.key === r.key ? 'border-[#e8c35a] bg-[#e8c35a]/10' : 'border-white/10 bg-white/[0.03] hover:border-white/25'}`}>
              {r.resultIcon && <img src={r.resultIcon} alt="" className="w-8 h-8 object-contain shrink-0" />}
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-[#f3ecd0] truncate">{r.resultName}</span>
                <span className="block text-[11px] text-white/40">{r.merchantName}</span>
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
              {sel.resultIcon && <img src={sel.resultIcon} alt="" className="w-12 h-12 object-contain" />}
              <div className="min-w-0 flex-1">
                <h3 className="text-[#f3ecd0] font-bold text-lg" style={{ fontFamily: 'Cinzel, serif' }}>{sel.resultName}</h3>
                <p className="text-xs text-white/50">Crafted at <b className="text-[#e8c35a]">{sel.merchantName}</b> · yields 1</p>
              </div>
              <button onClick={copyList} className="px-3 py-1.5 rounded-lg border border-[#e6c65a]/40 text-[#e6c65a] text-xs font-bold hover:bg-[#e6c65a]/10">Copy buy list</button>
            </div>

            <div className="bb-panel p-4">
              <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-2">Materials</p>
              <div className="space-y-1">
                {sel.materials.map(m => {
                  const c = costs?.unit.get(m.itemId);
                  const src = costs?.src.get(m.itemId);
                  return (
                    <div key={m.itemId} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-white/5">
                      {m.icon && <img src={m.icon} alt="" className="w-7 h-7 object-contain shrink-0" />}
                      <span className="text-sm text-[#f3ecd0] flex-1 min-w-0 truncate">{m.name} <span className="text-white/40">×{m.amount}</span></span>
                      <span className="text-xs text-white/50">{c != null ? `~${Math.round(c * m.amount)}g` : 'price?'}</span>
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
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">Merchant pays</p><p className="text-[#f3ecd0] font-bold tabular-nums">{p.revenue ? `${Math.round(p.revenue)}g` : '—'}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">Profit / craft</p>
                <p className={`font-bold tabular-nums ${p.profit > 0 ? 'text-green-400' : p.profit < 0 ? 'text-red-400' : 'text-yellow-300'}`}>{p.missing.length ? '—' : `${p.profit > 0 ? '+' : ''}${Math.round(p.profit)}g`}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-white/40">Margin</p>
                <p className={`font-bold tabular-nums ${p.margin > 0.1 ? 'text-green-400' : p.margin < -0.1 ? 'text-red-400' : 'text-yellow-300'}`}>{p.revenue ? `${Math.round(p.margin * 100)}%` : '—'}</p></div>
            </div>

            {(() => {
              const buyPrice = cat.prices.buy.get(sel.resultId);
              if (buyPrice == null || p.missing.length) return null;
              const diff = buyPrice - p.matCost;
              return (
                <p className="text-sm text-white/60">
                  {sel.merchantName} also sells this for <b className="text-[#f3ecd0]">{Math.round(buyPrice)}g</b> —{' '}
                  {diff > 0 ? <>buying it is <b className="text-green-400">{Math.round(diff)}g cheaper</b> than crafting.</> : <>crafting saves <b className="text-green-400">{Math.round(-diff)}g</b>.</>}
                </p>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- profit scanner ----------

function Sparkline({ series, w = 120, h = 26 }: { series: number[]; w?: number; h?: number }) {
  if (series.length < 2) return <span className="text-white/25 text-[10px]">—</span>;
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

function Scanner({ cat }: { cat: NonNullable<Awaited<ReturnType<typeof loadCraftCatalog>>> }) {
  const [costs, setCosts] = useState<CostMaps | null>(null);
  const [market, setMarket] = useState<Map<string, number>>(new Map());
  const [scanning, setScanning] = useState<{ done: number; total: number } | null>(null);
  const [q, setQ] = useState('');
  const [profitableOnly, setProfitableOnly] = useState(false);
  const [watched, setWatched] = useState<string[]>([]);
  const [history, setHistory] = useState<Record<string, { t: number; p: number }[]>>(loadCraftHistory);
  const [, setTick] = useState(0);

  useEffect(() => { setWatched(loadWatchedCrafts()); }, []);
  useEffect(() => {
    const h = () => { setWatched(loadWatchedCrafts()); setHistory(loadCraftHistory()); };
    window.addEventListener('craft-watch-changed', h);
    window.addEventListener('storage', h);
    return () => { window.removeEventListener('craft-watch-changed', h); window.removeEventListener('storage', h); };
  }, []);

  // Base costs once; market deep-scan fills gaps on demand.
  useEffect(() => { setCosts(craftCosts(cat)); }, [cat]);

  const profits = useMemo(() => {
    if (!costs) return [] as Profit[];
    return cat.recipes.map(r => recipeProfit(r, costs, cat.prices, market));
  }, [cat, costs, market]);

  // Record history points for watched crafts whenever profits change.
  useEffect(() => {
    for (const k of watched) {
      const p = profits.find(x => x.recipe.key === k);
      if (p && !p.missing.length) pushCraftHistory(k, p.profit);
    }
    setHistory(loadCraftHistory());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profits, watched]);

  const scanMarket = async () => {
    if (!costs || scanning) return;
    const queue = [...costs.unknown].filter(id => !market.has(id));
    const total = queue.length;
    if (!total) return;
    setScanning({ done: 0, total });
    const next = new Map(market);
    let finished = 0;
    const w = async () => {
      while (queue.length) {
        const id = queue.shift()!;
        const v = await marketValue(id);
        if (v != null) next.set(id, v);
        finished++;
        setScanning({ done: finished, total });
      }
    };
    await Promise.all([w(), w(), w(), w(), w(), w()]);
    setMarket(next);
    setScanning(null);
  };

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    let list = profits.filter(p => !p.missing.length && p.revenue > 0);
    if (profitableOnly) list = list.filter(p => p.profit > 0);
    if (term) list = list.filter(p => p.recipe.resultName.toLowerCase().includes(term) || p.recipe.merchantName.toLowerCase().includes(term));
    return list.sort((a, b) => b.profit - a.profit || b.margin - a.margin);
  }, [profits, q, profitableOnly]);

  const watchedRows = watched.map(k => profits.find(p => p.recipe.key === k)).filter(Boolean) as Profit[];

  const toggleWatch = (key: string) => {
    const next = watched.includes(key) ? watched.filter(k => k !== key) : [...watched, key];
    saveWatchedCrafts(next);
    setWatched(next);
  };

  return (
    <div>
      {watchedRows.length > 0 && (
        <div className="bb-panel p-4 mb-4">
          <p className="text-[#e8c35a] text-[11px] font-bold uppercase tracking-[0.18em] mb-2">Watching</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {watchedRows.map(p => {
              const hist = (history[p.recipe.key] || []).map(x => x.p);
              const profitable = p.profit > 0;
              return (
                <div key={p.recipe.key} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-[#f3ecd0] truncate">{p.recipe.resultName}</p>
                    <p className="text-[11px] text-white/45">{p.recipe.merchantName}</p>
                  </div>
                  <Sparkline series={hist} />
                  <span className={`text-xs font-bold tabular-nums w-16 text-right ${profitable ? 'text-green-400' : p.profit < 0 ? 'text-red-400' : 'text-yellow-300'}`}>
                    {p.profit > 0 ? '+' : ''}{Math.round(p.profit)}g
                  </span>
                  <button onClick={() => toggleWatch(p.recipe.key)} className="text-white/40 hover:text-red-400 text-sm" title="Stop watching">×</button>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-white/30 mt-2">Profit per craft in gold · line redraws as prices update · history kept locally</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Filter recipes…" className={`${inputCls} w-56`} />
        <button onClick={() => setProfitableOnly(s => !s)} className={chip(profitableOnly)}>Profitable only</button>
        <button onClick={scanMarket} disabled={!!scanning} className="px-3 py-1.5 rounded-lg border border-[#6cc7d4]/40 text-[#6cc7d4] text-xs font-bold hover:bg-[#6cc7d4]/10 disabled:opacity-40">
          {scanning ? `Scanning market prices ${scanning.done}/${scanning.total}…` : 'Include market prices'}
        </button>
        <span className="text-white/40 text-xs ml-auto">{rows.length} priced recipes</span>
      </div>

      <div className="bb-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-white/40 border-b border-white/10">
                <th className="px-3 py-2">Craft</th>
                <th className="px-3 py-2">Merchant</th>
                <th className="px-3 py-2 text-right">Cost</th>
                <th className="px-3 py-2 text-right">Sells for</th>
                <th className="px-3 py-2 text-right">Profit</th>
                <th className="px-3 py-2 text-right">Margin</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 100).map(p => (
                <tr key={p.recipe.key} className="border-b border-white/5 hover:bg-white/[0.03]">
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      {p.recipe.resultIcon && <img src={p.recipe.resultIcon} alt="" className="w-6 h-6 object-contain" />}
                      <span className="text-[#f3ecd0]">{p.recipe.resultName}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2 text-white/55 text-xs">{p.recipe.merchantName}</td>
                  <td className="px-3 py-2 text-right text-white/70 tabular-nums">{Math.round(p.matCost)}g</td>
                  <td className="px-3 py-2 text-right text-white/70 tabular-nums">{Math.round(p.revenue)}g</td>
                  <td className={`px-3 py-2 text-right font-bold tabular-nums ${p.profit > 0 ? 'text-green-400' : p.profit < 0 ? 'text-red-400' : 'text-yellow-300'}`}>
                    {p.profit > 0 ? '+' : ''}{Math.round(p.profit)}g
                  </td>
                  <td className={`px-3 py-2 text-right tabular-nums ${p.margin > 0.1 ? 'text-green-400' : p.margin < -0.1 ? 'text-red-400' : 'text-yellow-300'}`}>
                    {Math.round(p.margin * 100)}%
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button onClick={() => toggleWatch(p.recipe.key)} className={`text-xs font-bold px-2 py-1 rounded border ${watched.includes(p.recipe.key) ? 'border-[#e8c35a] text-[#e8c35a]' : 'border-white/15 text-white/50 hover:border-[#e8c35a]/60'}`}>
                      {watched.includes(p.recipe.key) ? 'Watching' : 'Watch'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 100 && <p className="text-white/35 text-xs px-3 py-2 border-t border-white/10">Showing top 100 of {rows.length} — use the filter to narrow down.</p>}
      </div>
    </div>
  );
}

// ---------- page ----------

export default function Crafting() {
  const [tab, setTab] = useState<'calc' | 'scan'>('calc');
  const { cat, err } = useCatalog();
  return (
    <div className="min-h-screen p-3 sm:p-8" style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <div className="max-w-[1400px] mx-auto relative z-10">
        <Header />
        <header className="mb-6 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Crafting</h1>
          <p className="text-[#6cc7d4] italic mb-4" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Every recipe, priced — is it worth the materials?</p>
          <div className="flex justify-center gap-2">
            <button onClick={() => setTab('calc')} className={chip(tab === 'calc')}>Calculator</button>
            <button onClick={() => setTab('scan')} className={chip(tab === 'scan')}>Profit scanner</button>
          </div>
        </header>
        {!cat && !err && <p className="text-white/50 text-center py-10">Reading the merchants' ledgers…</p>}
        {err && <LoadError compact message="The merchants didn't answer." onRetry={() => window.location.reload()} />}
        {cat && (tab === 'calc' ? <Calculator cat={cat} /> : <Scanner cat={cat} />)}
      </div>
    </div>
  );
}
