'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  loadCraftCatalog, craftCosts, recipeProfit, loadMarketPrices,
  cachedMarketMaps, fetchCraftPriceSeries, profitSeriesFor,
  loadWatchedCrafts, loadCraftHistory, pushCraftHistory,
} from '../lib/crafting';
import type { Recipe, Profit } from '../lib/crafting';

/* eslint-disable @typescript-eslint/no-explicit-any */

type Row = { key: string; name: string; merchant: string; profit: number; icon?: string; hist: number[] };

// Watched crafting recipes on the home page: profit per craft as a sparkline,
// red = losing gold, green = profitable, yellow = break-even. The line redraws
// every 5s; prices refresh every minute (all upstream data is cached).
export default function CraftTicker() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [drawTick, setDrawTick] = useState(0);
  const computing = useRef(false);

  const compute = async () => {
    if (computing.current) return;
    const keys = loadWatchedCrafts();
    if (!keys.length) { setRows([]); return; }
    computing.current = true;
    try {
      const cat = await loadCraftCatalog();
      // Watch keys are item ids — price the transitive closure of every recipe
      // variant's materials (ore inside the ingot inside the gauntlet).
      const needed = new Set<string>();
      const queue = [...keys];
      while (queue.length) {
        const id = queue.shift()!;
        if (needed.has(id)) continue;
        needed.add(id);
        for (const r of cat.byResult.get(id) || []) {
          for (const m of r.materials) if (!needed.has(m.itemId)) queue.push(m.itemId);
        }
      }
      const infos = await loadMarketPrices([...needed]);
      // Merge the localStorage cache so craftable intermediates see every price
      // ever fetched, not just this watch list's ids.
      const cm = cachedMarketMaps();
      for (const [id, i] of infos) {
        const c = i.fair ?? i.ask;
        if (c != null) cm.cost.set(id, c);
        const f = i.fair ?? i.ask;
        if (f != null) cm.fair.set(id, f);
      }
      const costs = craftCosts(cat, cm.cost);
      const fair = cm.fair;
      // Real profit history from D1 price snapshots (shared across visitors).
      const series = await fetchCraftPriceSeries([...needed]);
      const out: Row[] = [];
      for (const id of keys) {
        const recs = cat.byResult.get(id) || [];
        if (!recs.length) continue;
        let best: { r: Recipe; p: Profit } | null = null;
        for (const r of recs) {
          const p = recipeProfit(r, costs, cat.prices, fair, infos.get(r.resultId));
          if (p.missing.length) continue;
          if (!best || p.profit > best.p.profit) best = { r, p };
        }
        if (!best) continue;
        pushCraftHistory(id, best.p.profit);
        const merchants = [...new Set(recs.map(r => r.merchantName))].sort().join(', ');
        const srv = profitSeriesFor(id, cat, series).map(x => x[1]);
        const local = (loadCraftHistory()[id] || []).map(x => x.p);
        out.push({
          key: id, name: best.r.resultName, merchant: merchants, profit: best.p.profit,
          icon: best.r.resultIcon, hist: srv.length >= 2 ? srv.slice(-60) : local.slice(-60),
        });
      }
      setRows(out);
    } finally {
      computing.current = false;
    }
  };

  useEffect(() => {
    compute();
    const onChange = () => compute();
    window.addEventListener('craft-watch-changed', onChange);
    window.addEventListener('storage', onChange);
    const refresh = setInterval(() => { if (!document.hidden) compute(); }, 60_000);
    const draw = setInterval(() => setDrawTick(t => t + 1), 5_000);
    return () => {
      window.removeEventListener('craft-watch-changed', onChange);
      window.removeEventListener('storage', onChange);
      clearInterval(refresh);
      clearInterval(draw);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (rows === null) return null; // nothing watched or still loading — stay quiet
  if (rows.length === 0) return null;

  return (
    <div className="bb-panel rounded-xl shadow-2xl scale-border mt-6 p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-white font-bold">Watched Crafts <span className="text-white/40 font-normal text-xs">profit per craft · red loses, green wins, yellow breaks even</span></h3>
        <Link href="/crafting" className="text-[#6cc7d4]/80 text-xs hover:text-[#6cc7d4]">Crafting →</Link>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {rows.map(r => {
          const series = r.hist.slice(-60);
          const min = Math.min(...series, 0), max = Math.max(...series, 0), span = max - min || 1;
          const w = 140, h = 30;
          const pts = series.map((v, i) => `${(i / Math.max(1, series.length - 1)) * w},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(' ');
          const color = r.profit > 0 ? '#6fcf8a' : r.profit < 0 ? '#f87171' : '#e8c35a';
          return (
            <div key={r.key} className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
              {r.icon && <img src={r.icon} alt="" className="w-8 h-8 object-contain shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className="text-sm text-[#f3ecd0] truncate">{r.name}</p>
                <p className="text-[11px] text-white/45 truncate">{r.merchant}</p>
              </div>
              <svg key={drawTick} width={w} height={h} className="shrink-0 craft-draw" style={{ ['--craft-len' as any]: 100 }} aria-hidden="true">
                <polyline points={pts} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="2" pathLength={100} strokeDasharray="100" strokeDashoffset="100" />
                <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" pathLength={100} strokeDasharray="100" strokeDashoffset="100" className="craft-draw-line" />
              </svg>
              <span className="text-xs font-bold tabular-nums w-14 text-right shrink-0" style={{ color }}>
                {r.profit > 0 ? '+' : ''}{Math.round(r.profit)}g
              </span>
            </div>
          );
        })}
      </div>
      <style>{`
        .craft-draw-line { animation: craftDraw 1.2s ease-out forwards; }
        @keyframes craftDraw { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
        @media (prefers-reduced-motion: reduce) { .craft-draw-line { animation: none; stroke-dashoffset: 0; } }
      `}</style>
    </div>
  );
}
