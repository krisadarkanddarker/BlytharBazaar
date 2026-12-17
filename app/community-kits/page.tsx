'use client';

import { useEffect, useRef, useState } from 'react';
import Header from '../components/Header';
import LoadError from '../components/LoadError';

const SORTS = [
  { v: 'new', label: 'Newest' },
  { v: 'old', label: 'Oldest' },
  { v: 'cost', label: 'Cheapest' },
  { v: 'costdesc', label: 'Priciest' },
  { v: 'gs', label: 'Highest gear score' },
];

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24); if (d < 30) return `${d}d ago`;
  const mo = Math.floor(d / 30); if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(mo / 12)}y ago`;
}

export default function CommunityKits() {
  const [kits, setKits] = useState<any[] | null>(null);
  const [classes, setClasses] = useState<string[]>([]);
  const [gamemodes, setGamemodes] = useState<string[]>([]);
  const [tagCounts, setTagCounts] = useState<{ tag: string; count: number }[]>([]);
  const [creators, setCreators] = useState<string[]>([]);
  const [author, setAuthor] = useState('');
  const [creator, setCreator] = useState('');
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [gm, setGm] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('new');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadErr, setLoadErr] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const params = (p: number) => {
    const s = new URLSearchParams({ page: String(p) });
    if (q.trim()) s.set('q', q.trim());
    if (cls) s.set('cls', cls);
    if (gm) s.set('gm', gm);
    if (tag) s.set('tag', tag);
    if (creator.trim()) s.set('creator', creator.trim());
    if (author) s.set('author', author);
    if (sort !== 'new') s.set('sort', sort);
    return s;
  };

  const load = async (p: number, append = false) => {
    if (append) setLoadingMore(true);
    try {
      const r = await fetch(`/rooms/api/kits?${params(p)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      setKits(prev => append ? [...(prev || []), ...(d.kits || [])] : (d.kits || []));
      setHasMore(!!d.hasMore);
      setPage(p + 1);
      setLoadErr(false);
      if (d.classes) setClasses(d.classes);
      if (d.gamemodes) setGamemodes(d.gamemodes);
      if (d.creators) setCreators(d.creators);
    } catch {
      if (!append) { setKits([]); setLoadErr(true); }
    } finally {
      setLoadingMore(false);
    }
  };

  // Honour ?author=<id> / ?creator=<name> links (e.g. from a profile page).
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const a = sp.get('author');
    const c = sp.get('creator');
    if (a) setAuthor(a);
    if (c) setCreator(c);
  }, []);

  // Tag cloud: most-used first (the API returns them sorted by count).
  useEffect(() => {
    fetch('/rooms/api/kits/tags').then(r => r.ok ? r.json() : { tags: [] }).then(d => setTagCounts(d.tags || [])).catch(() => {});
  }, []);

  // Reload from page 1 whenever filters change (debounced for typing).
  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => { setKits(null); load(1); }, (q || creator) ? 350 : 0);
    return () => { if (debounce.current) clearTimeout(debounce.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, cls, gm, tag, sort, creator, author]);

  const useKit = async (id: string) => {
    try {
      const r = await fetch(`/rooms/api/kits/${id}`);
      const d = r.ok ? await r.json() : null;
      if (d?.payload) window.location.href = `/kit-builder?kit=${encodeURIComponent(d.payload)}`;
      else alert('Could not load that kit — try again.');
    } catch { alert('Could not load that kit — try again.'); }
  };

  const inputCls = 'px-3 py-2 bg-[#0a1610] border border-[#e8c35a]/40 rounded-lg text-sm text-[#f3ead2] placeholder-white/30 focus:outline-none focus:border-[#e8c35a]';
  const tagChip = (t: string, active: boolean, count?: number) => (
    <button
      key={t}
      onClick={() => setTag(active ? '' : t)}
      className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${active ? 'bg-[#bea8f2]/30 border-[#bea8f2] text-[#e6dcff]' : 'bg-white/5 border-white/15 text-white/70 hover:border-[#bea8f2]/60 hover:text-[#e6dcff]'}`}
    >
      {t}{count != null && count > 0 ? <span className="ml-1 opacity-50">{count}</span> : null}
    </button>
  );

  return (
    <div className="min-h-screen p-3 sm:p-8" style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <div className="max-w-[1200px] mx-auto relative z-10">
        <Header />
        <header className="mb-6 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Community Kits</h1>
          <p className="text-[#bea8f2] italic mb-4" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Loadouts players built and published</p>
          <a href="/kit-builder" className="inline-block px-5 py-2 rounded border border-[#bea8f2]/40 bg-[#bea8f2]/10 text-[#bea8f2] text-sm font-bold hover:bg-[#bea8f2]/20 transition-colors">Create a kit</a>
        </header>

        <div className="flex flex-wrap items-center justify-center gap-2 mb-4">
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search by name…"
            className={`${inputCls} w-56`}
          />
          <select value={cls} onChange={e => setCls(e.target.value)} className={inputCls}>
            <option value="">All classes</option>
            {classes.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={gm} onChange={e => setGm(e.target.value)} className={inputCls}>
            <option value="">All gamemodes</option>
            {gamemodes.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
          <input
            value={creator}
            onChange={e => setCreator(e.target.value)}
            placeholder="Creator…"
            list="kit-creators"
            className={`${inputCls} w-44`}
          />
          <datalist id="kit-creators">
            {creators.map(c => <option key={c} value={c} />)}
          </datalist>
          {author && (
            <button onClick={() => setAuthor('')} className="px-3 py-2 rounded-lg border border-[#bea8f2]/40 bg-[#bea8f2]/10 text-[#bea8f2] text-xs font-bold hover:bg-[#bea8f2]/20 transition-colors">
              One creator ✕
            </button>
          )}
          <select value={sort} onChange={e => setSort(e.target.value)} className={inputCls}>
            {SORTS.map(s => <option key={s.v} value={s.v}>{s.label}</option>)}
          </select>
        </div>

        {tagCounts.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 mb-6">
            <button onClick={() => setTag('')} className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${!tag ? 'bg-[#bea8f2]/30 border-[#bea8f2] text-[#e6dcff]' : 'bg-white/5 border-white/15 text-white/70 hover:border-[#bea8f2]/60 hover:text-[#e6dcff]'}`}>All</button>
            {tagCounts.slice(0, 10).map(t => tagChip(t.tag, tag === t.tag, t.count))}
          </div>
        )}
        {tag && !tagCounts.some(t => t.tag === tag) && (
          <div className="flex justify-center mb-6">{tagChip(tag, true)}</div>
        )}

        {kits === null ? (
          <p className="text-center text-white/50">Loading…</p>
        ) : loadErr ? (
          <LoadError compact message="The kit vault didn't answer." onRetry={() => { setKits(null); load(1); }} />
        ) : kits.length === 0 ? (
          <p className="text-center text-white/40 italic">{q || cls || tag || creator || author ? 'No kits match those filters.' : 'No kits published yet — build one in the Kit Builder and hit Publish kit.'}</p>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {kits.map(k => (
                <div key={k.id} className="bb-panel bb-card p-4 flex flex-col gap-2">
                  <div className="flex items-center gap-3">
                    {k.posterAvatar
                      ? <img src={k.posterAvatar} className="w-9 h-9 rounded-full object-cover border border-[#bea8f2]/40" alt="" />
                      : <span className="w-9 h-9 rounded-full bg-[#1b3326] text-[#e6c65a] flex items-center justify-center text-sm font-bold">{(k.poster || '?').charAt(0)}</span>}
                    <div className="min-w-0">
                      <p className="text-[#f3ecd0] font-bold text-sm truncate">{k.name}</p>
                      <p className="text-white/50 text-xs truncate">
                        by <a className="text-white/70 hover:text-[#e6c65a]" href={`/rooms/u/${k.posterId}`}>{k.poster}</a>
                        {k.posterVerified ? <span className="text-green-400 ml-1">✓</span> : null}
                      </p>
                    </div>
                  </div>
                  <p className="text-white/60 text-xs">{[k.gamemode, k.cls, k.gearScore != null ? `GS ${k.gearScore}` : null, k.cost != null ? `${k.cost.toLocaleString()}g` : null].filter(Boolean).join(' · ')}</p>
                  <p className="text-white/40 text-[11px]">
                    {k.patch ? <span title="Game patch this kit was built on">{k.patch}</span> : null}
                    {k.patch && k.createdAt ? ' · ' : ''}
                    {k.createdAt ? <span title={new Date(k.createdAt).toLocaleDateString()}>posted {timeAgo(k.createdAt)}</span> : null}
                  </p>
                  {k.tags?.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {k.tags.map((t: string) => (
                        <button key={t} onClick={() => setTag(tag === t ? '' : t)} className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${tag === t ? 'bg-[#bea8f2]/30 border-[#bea8f2] text-[#e6dcff]' : 'bg-white/5 border-white/15 text-white/60 hover:border-[#bea8f2]/60 hover:text-[#e6dcff]'}`}>{t}</button>
                      ))}
                    </div>
                  )}
                  {k.description && <p className="text-white/50 text-xs line-clamp-2">{k.description}</p>}
                  <button onClick={() => useKit(k.id)} className="mt-auto px-3 py-1.5 rounded bg-[#bea8f2]/15 border border-[#bea8f2]/40 text-[#bea8f2] text-xs font-bold hover:bg-[#bea8f2]/25 transition-colors">Use this kit</button>
                </div>
              ))}
            </div>
            {hasMore && (
              <div className="text-center mt-6">
                <button onClick={() => load(page, true)} disabled={loadingMore} className="px-5 py-2 rounded border border-white/20 text-white/70 text-sm font-bold hover:bg-white/5 disabled:opacity-50">
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
