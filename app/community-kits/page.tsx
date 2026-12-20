'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Header from '../components/Header';
import Loader from '../components/Loader';
import LoadError from '../components/LoadError';
import { getMe, type MeUser } from '../lib/account';
import { decodeKitPayload, kitGearFromPayload } from '../lib/kitPayload';
import { parseSimSide, sendKitToSim, type SimSide } from '../lib/simPick';
import { useEscape } from '../lib/useEscape';

const CharacterViewer = dynamic(() => import('../components/CharacterViewer'), { ssr: false });

const SORTS = [
  { v: 'new', label: 'Newest' },
  { v: 'top', label: 'Most liked' },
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
  const router = useRouter();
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
  const [showAll, setShowAll] = useState(false);
  const [preview, setPreview] = useState<{ id: string; name: string; cls?: string | null; skin?: string | null; poster?: string; vitals?: any[] | null; payload?: any } | null>(null);
  useEscape(!!preview, () => setPreview(null));
  const [me, setMe] = useState<MeUser | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  // ?pick=atk|def: opened from the Combat Sim to choose a kit for one side.
  const [pickSide, setPickSide] = useState<SimSide | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const params = (p: number) => {
    const s = new URLSearchParams({ page: String(p) });
    if (q.trim()) s.set('q', q.trim());
    if (cls) s.set('cls', cls);
    if (gm) s.set('gm', gm);
    if (tag) s.set('tag', tag);
    if (creator.trim()) s.set('creator', creator.trim());
    if (author) s.set('author', author);
    if (showAll) s.set('per', '200');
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
    setPickSide(parseSimSide(sp.get('pick')));
    if (a) setAuthor(a);
    if (c) setCreator(c);
  }, []);

  // Tag cloud: most-used first (the API returns them sorted by count).
  useEffect(() => {
    fetch('/rooms/api/kits/tags').then(r => r.ok ? r.json() : { tags: [] }).then(d => setTagCounts(d.tags || [])).catch(() => {});
    getMe().then(setMe);
  }, []);

  // Reload from page 1 whenever filters change (debounced for typing).
  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => { setKits(null); load(1); }, (q || creator) ? 350 : 0);
    return () => { if (debounce.current) clearTimeout(debounce.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, cls, gm, tag, sort, creator, author, showAll]);

  const useKit = async (id: string, name?: string) => {
    try {
      const r = await fetch(`/rooms/api/kits/${id}`);
      const d = r.ok ? await r.json() : null;
      if (d?.payload && pickSide) sendKitToSim(pickSide, d.payload, name || d.name || 'Community kit', 'community');
      else if (d?.payload) router.push(`/kit-builder?kit=${encodeURIComponent(d.payload)}`);
      else alert('Could not load that kit — try again.');
    } catch { alert('Could not load that kit — try again.'); }
  };

  const openPreview = async (k: any) => {
    setPreview({ id: k.id, name: k.name, cls: k.cls, skin: k.skin, poster: k.poster, vitals: k.vitals || null, payload: null });
    try {
      const r = await fetch(`/rooms/api/kits/${k.id}`);
      const d = r.ok ? await r.json() : null;
      if (d?.payload) setPreview(p => p && p.id === k.id ? { ...p, payload: decodeKitPayload(d.payload) } : p);
    } catch { /* preview still shows vitals */ }
  };

  const editKit = async (id: string) => {
    try {
      const r = await fetch(`/rooms/api/kits/${id}`);
      const d = r.ok ? await r.json() : null;
      if (d?.payload) router.push(`/kit-builder?kit=${encodeURIComponent(d.payload)}&edit=${encodeURIComponent(id)}`);
      else alert('Could not load that kit — try again.');
    } catch { alert('Could not load that kit — try again.'); }
  };

  const simKit = async (id: string) => {
    try {
      const r = await fetch(`/rooms/api/kits/${id}`);
      const d = r.ok ? await r.json() : null;
      if (d?.payload) router.push(`/sim?kit=${encodeURIComponent(d.payload)}`);
      else alert('Could not load that kit — try again.');
    } catch { alert('Could not load that kit — try again.'); }
  };

  // Like or unlike a kit (one per account; not your own).
  const [liking, setLiking] = useState<string | null>(null);
  const likeKit = async (k: any) => {
    if (!me) { if (confirm('Sign in to like kits. Go to sign in?')) window.location.href = '/rooms/account'; return; }
    if (k.posterId === me.id || liking) return;
    setLiking(k.id);
    try {
      const r = await fetch(`/rooms/api/kits/${k.id}/like`, { method: 'POST', credentials: 'include' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not like that kit.');
      setKits(prev => (prev || []).map(x => x.id === k.id ? { ...x, liked: d.liked, likes: d.likes } : x));
    } catch (x: any) { alert(x.message); } finally { setLiking(null); }
  };

  const deleteKit = async (k: any) => {
    if (!confirm(`Delete "${k.name}"? This removes it from Community Kits for everyone.`)) return;
    try {
      const r = await fetch(`/rooms/api/kits/${k.id}`, { method: 'DELETE', credentials: 'include' });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'Delete failed.'); }
      setKits(prev => (prev || []).filter(x => x.id !== k.id));
    } catch (x: any) { alert(x.message); }
  };

  // A few headline stats for the card face; full breakdown lives in the preview modal.
  const VITAL_PICK = ['Health', 'Physical Damage Reduction', 'Magical Damage Reduction', 'Physical Power Bonus', 'Magic Power Bonus', 'Move Speed', 'Cooldown Reduction Bonus'];
  const vitalChips = (vitals: any[] | null | undefined) => {
    if (!vitals) return [];
    const found: { label: string; value: string }[] = [];
    for (const label of VITAL_PICK) {
      for (const sec of vitals) {
        const row = sec.r?.find((r: any) => r.l === label);
        if (row && row.v !== '0%' && row.v !== '0') { found.push({ label, value: row.v }); break; }
      }
      if (found.length >= 4) break;
    }
    return found;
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
          <p className="text-[#bea8f2] italic mb-4" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>{pickSide ? `Pick a kit for the Combat Sim ${pickSide === 'atk' ? '(your build)' : '(target)'}` : 'Loadouts players built and published'}</p>
          {pickSide
            ? <Link href="/sim" className="inline-block px-5 py-2 rounded border border-[#8f9cf5]/40 bg-[#8f9cf5]/10 text-[#b9c2ff] text-sm font-bold hover:bg-[#8f9cf5]/20 transition-colors">Back to the sim</Link>
            : <Link href="/kit-builder" className="inline-block px-5 py-2 rounded border border-[#bea8f2]/40 bg-[#bea8f2]/10 text-[#bea8f2] text-sm font-bold hover:bg-[#bea8f2]/20 transition-colors">Create a kit</Link>}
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
          <div className="text-center py-10"><Loader /></div>
        ) : loadErr ? (
          <LoadError compact message="The kit vault didn't answer." onRetry={() => { setKits(null); load(1); }} />
        ) : kits.length === 0 ? (
          <p className="text-center text-white/40 italic">{q || cls || tag || creator || author ? 'No kits match those filters.' : 'No kits published yet — build one in the Kit Builder and hit Publish kit.'}</p>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {kits.map(k => (
                <div key={k.id} onClick={() => useKit(k.id, k.name)} className="bb-panel bb-card p-4 flex flex-col gap-2 cursor-pointer">
                  <div className="flex items-center gap-3">
                    {k.posterAvatar
                      ? <img src={k.posterAvatar} loading="lazy" className="w-9 h-9 rounded-full object-cover border border-[#bea8f2]/40" alt="" />
                      : <span className="w-9 h-9 rounded-full bg-[#1b3326] text-[#e6c65a] flex items-center justify-center text-sm font-bold">{(k.poster || '?').charAt(0)}</span>}
                    <div className="min-w-0 flex-1">
                      <p className="text-[#f3ecd0] font-bold text-sm truncate">{k.name}</p>
                      <p className="text-white/50 text-xs truncate">
                        by <a className="text-white/70 hover:text-[#e6c65a]" href={`/rooms/u/${k.posterId}`} onClick={e => e.stopPropagation()}>{k.poster}</a>
                        {k.posterVerified ? <span className="text-green-400 ml-1">✓</span> : null}
                      </p>
                    </div>
                    {(() => {
                      const own = !!me && k.posterId === me.id;
                      return (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); likeKit(k); }}
                          disabled={own || liking === k.id}
                          aria-pressed={!!k.liked}
                          aria-label={own ? `${k.likes || 0} likes on your kit` : k.liked ? 'Unlike this kit' : 'Like this kit'}
                          title={own ? 'Likes on your kit' : k.liked ? 'Unlike' : 'Like'}
                          className={`shrink-0 min-w-[44px] h-9 px-2.5 rounded-full border flex items-center justify-center gap-1 text-xs font-bold transition-colors ${k.liked ? 'bg-[#e6c65a]/15 border-[#e6c65a] text-[#e6c65a]' : 'bg-white/5 border-white/15 text-white/60'} ${own ? 'cursor-default opacity-70' : 'hover:border-[#e6c65a]/70 hover:text-[#e6c65a]'}`}
                        >
                          <span aria-hidden className="text-sm leading-none">{k.liked ? '♥' : '♡'}</span>
                          <span>{k.likes || 0}</span>
                        </button>
                      );
                    })()}
                  </div>
                  <p className="text-white/60 text-xs">{[k.gamemode, k.cls, k.gearScore != null ? `GS ${k.gearScore}` : null, k.cost != null ? `${k.cost.toLocaleString()}g` : null].filter(Boolean).join(' · ')}</p>
                  {vitalChips(k.vitals).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {vitalChips(k.vitals).map(v => (
                        <span key={v.label} className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[11px] text-white/60" title={v.label}>{v.label.split(' ')[0]} <span className="text-[#e6c65a] font-bold">{v.value}</span></span>
                      ))}
                    </div>
                  )}
                  <p className="text-white/40 text-[11px]">
                    {k.patch ? <span title="Game patch this kit was built on">{k.patch}</span> : null}
                    {k.patch && k.createdAt ? ' · ' : ''}
                    {k.createdAt ? <span title={new Date(k.createdAt).toLocaleDateString()}>posted {timeAgo(k.createdAt)}</span> : null}
                  </p>
                  {k.tags?.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {k.tags.map((t: string) => (
                        <button key={t} onClick={(e) => { e.stopPropagation(); setTag(tag === t ? '' : t); }} className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${tag === t ? 'bg-[#bea8f2]/30 border-[#bea8f2] text-[#e6dcff]' : 'bg-white/5 border-white/15 text-white/60 hover:border-[#bea8f2]/60 hover:text-[#e6dcff]'}`}>{t}</button>
                      ))}
                    </div>
                  )}
                  {k.description && <p className="text-white/50 text-xs line-clamp-2">{k.description}</p>}
                  <div className="mt-auto flex gap-2">
                    <button onClick={(e) => { e.stopPropagation(); openPreview(k); }} className="flex-1 px-3 py-1.5 rounded border border-white/20 text-white/70 text-xs font-bold hover:bg-white/10 transition-colors">Preview</button>
                    <button onClick={(e) => { e.stopPropagation(); useKit(k.id, k.name); }} className="flex-1 px-3 py-1.5 rounded bg-[#bea8f2]/15 border border-[#bea8f2]/40 text-[#bea8f2] text-xs font-bold hover:bg-[#bea8f2]/25 transition-colors">{pickSide ? 'Use in sim' : 'Use this kit'}</button>
                    {!pickSide && <button onClick={(e) => { e.stopPropagation(); simKit(k.id); }} className="px-3 py-1.5 rounded border border-[#8f9cf5]/40 bg-[#8f9cf5]/10 text-[#b9c2ff] text-xs font-bold hover:bg-[#8f9cf5]/20 transition-colors" title="Run this kit in the Combat Sim">Sim</button>}
                  </div>
                  {me && k.posterId === me.id && (
                    <div className="flex gap-2">
                      <button onClick={(e) => { e.stopPropagation(); editKit(k.id); }} className="flex-1 px-3 py-1 rounded border border-[#d4b45f]/40 bg-[#d4b45f]/10 text-[#d4b45f] text-[11px] font-bold hover:bg-[#d4b45f]/20 transition-colors">Edit</button>
                      <button onClick={(e) => { e.stopPropagation(); deleteKit(k); }} className="flex-1 px-3 py-1 rounded border border-red-400/40 bg-red-400/10 text-red-300 text-[11px] font-bold hover:bg-red-400/20 transition-colors">Delete</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {!showAll && hasMore && (
              <div className="text-center mt-6 flex items-center justify-center gap-3">
                <button onClick={() => load(page, true)} disabled={loadingMore} className="px-5 py-2 rounded border border-white/20 text-white/70 text-sm font-bold hover:bg-white/5 disabled:opacity-50">
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
                <button onClick={() => setShowAll(true)} className="px-5 py-2 rounded border border-[#bea8f2]/40 bg-[#bea8f2]/10 text-[#bea8f2] text-sm font-bold hover:bg-[#bea8f2]/20">
                  Show all
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {preview && (
        <div className="fixed inset-0 z-[9998] bg-black/70 flex items-center justify-center p-4" onClick={() => setPreview(null)}>
          <div className="bb-panel rounded-xl p-5 w-full max-w-2xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 mb-3">
              <div>
                <h3 className="text-[#f3ecd0] font-bold text-xl" style={{ fontFamily: 'Cinzel, serif' }}>{preview.name}</h3>
                <p className="text-white/50 text-xs mt-1">
                  {preview.cls || 'Kit'}{preview.skin ? ` · ${preview.skin}` : ''}
                </p>
              </div>
              <button onClick={() => setPreview(null)} className="text-white/50 hover:text-white text-xl leading-none" aria-label="Close">×</button>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="rounded-lg border border-[#e6c65a]/15 bg-gradient-to-b from-[#0c1710] to-[#07110c] overflow-hidden" style={{ minHeight: 300 }}>
                {preview.payload ? (
                  <CharacterViewer
                    classKey={preview.payload.c || ''}
                    skinId={preview.payload.s || ''}
                    gear={kitGearFromPayload(preview.payload.k)}
                    height={320}
                  />
                ) : (
                  <div className="h-full flex items-center justify-center text-white/40 text-sm p-6 text-center">Loading character…</div>
                )}
              </div>
              <div>
                {preview.vitals?.length ? (
                  <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                    {preview.vitals.map((sec: any) => (
                      <div key={sec.t}>
                        <p className="text-[#bea8f2] text-[11px] font-bold uppercase tracking-[0.18em] mb-1 pb-1 border-b border-[#bea8f2]/25">{sec.t}</p>
                        {(sec.r || []).map((r: any) => (
                          <div key={r.l} className="flex justify-between text-sm border-b border-white/5 py-0.5">
                            <span className="text-white/60">{r.l}</span>
                            <span className="font-semibold tabular-nums text-white/90">{r.v}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-white/40 italic text-sm">No stat snapshot for this kit.</p>
                )}
                <button onClick={() => preview && useKit(preview.id, preview.name)} className="mt-4 w-full px-4 py-2 rounded bg-[#bea8f2]/15 border border-[#bea8f2]/40 text-[#bea8f2] text-sm font-bold hover:bg-[#bea8f2]/25 transition-colors">
                  {pickSide ? 'Use in sim' : 'Use this kit'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
