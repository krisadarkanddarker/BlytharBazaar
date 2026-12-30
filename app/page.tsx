'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Header from './components/Header';
import Loader from './components/Loader';
import LoadError from './components/LoadError';
import { TERMS, TERM_REGEX, TERM_CLASS } from './lib/chatTerms';
import { getCachedItem, fetchItem, subscribeCache } from './lib/itemCache';
import { loadWatch, saveWatch, syncWatchlist, ackWatch, atTarget, type WatchEntry } from './lib/watchlist';
import { nameClass } from './lib/names';
import { getVerifiedNames } from './lib/verifiedNames';
import { getMe } from './lib/account';
import CraftTicker from './components/CraftTicker';
import { CRAFTING_ENABLED } from './lib/features';
import { BULLETIN, RELEASES, formatNoteDate } from './lib/changelog';
import { renderDiscordMd } from './lib/discordMd';

const DISCORD_INVITE = 'https://discord.gg/w4uUhQK3w8';

// Announcement feed: bulletin posts + patch-note releases, newest first.
// The latest release's patch notes stay pinned on top.
const LATEST_RELEASE = RELEASES[0]?.slug;
const ANNOUNCEMENTS = [
  ...BULLETIN.map(p => ({ key: `b-${p.date}-${p.title}`, date: p.date, tag: p.tag, title: p.title, body: p.body, href: p.href, cta: p.cta, pinned: false })),
  ...RELEASES.map(r => ({ key: `r-${r.slug}`, date: r.date, tag: 'Patch Notes' as const, title: `${r.title} Patch Notes`, body: r.summary, href: `/changelog#${r.slug}`, cta: 'Read the notes', pinned: r.slug === LATEST_RELEASE })),
].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date));

const RX_EMOJIS = ['👍', '❤️', '🔥', '💀', '⚔️', '😂', '😮', '🎉'];
type RxList = { emoji: string; count: number; mine: boolean }[];

const RARITY_COLORS: Record<string, string> = {
  poor: 'text-gray-500', common: 'text-gray-300', uncommon: 'text-green-300',
  rare: 'text-blue-300', epic: 'text-purple-300', legendary: 'text-orange-300',
  unique: 'text-yellow-300', artifact: 'text-red-400',
};

const stripP = (s: string) => String(s).replace(/^(primary_|secondary_|effect_)/, '');

// Tiny inline sparkline for the players-online stat
function PopSpark({ series }: { series: number[] }) {
  const w = 90, h = 22, pad = 2;
  const min = Math.min(...series), max = Math.max(...series), span = max - min || 1;
  const pts = series.map((v, i) => `${(i / (series.length - 1)) * w},${(h - pad - ((v - min) / span) * (h - pad * 2)).toFixed(1)}`).join(' ');
  return <svg width={w} height={h} className="opacity-70 shrink-0" aria-hidden="true"><polyline points={pts} fill="none" stroke="#6fcf8a" strokeWidth="1.5" /></svg>;
}

// Same link the Live Market uses: item, rarity and the listing's rolled stats,
// so Item Check opens on this exact roll.
function priceCheckHref(l: any, rar: string) {
  const p = new URLSearchParams();
  p.set('item', (l.archetype || l.item_id || '').replace(/_\d+$/, ''));
  if (rar) p.set('rarity', rar);
  for (const [k, v] of Object.entries(l.attributes || {})) {
    if (!k.startsWith('secondary_')) continue;
    p.set(k.replace(/^secondary_/, '').replace(/^effect_/, ''), String(v));
  }
  return `/item-check?${p}`;
}

export default function Home() {
  const [messages, setMessages] = useState<any[]>([]);
  const seenIds = useRef<Set<number>>(new Set());
  const [newIds, setNewIds] = useState<Set<number>>(new Set());
  const [ticker, setTicker] = useState<any[]>([]);
  // Set once a request has finished (success or not) so spinners never hang
  const [done, setDone] = useState({ ticker: false, chat: false, patch: false });
  const markDone = (k: 'ticker' | 'chat' | 'patch') => setDone(d => ({ ...d, [k]: true }));
  const [errs, setErrs] = useState({ ticker: false, chat: false, patch: false });
  const markErr = (k: 'ticker' | 'chat' | 'patch') => setErrs(e => ({ ...e, [k]: true }));
  const clearErr = (k: 'ticker' | 'chat' | 'patch') => setErrs(e => ({ ...e, [k]: false }));
  const [marketTotal, setMarketTotal] = useState<number | null>(null);
  const [displayTotal, setDisplayTotal] = useState(0);
  const [pop, setPop] = useState<{ online: number; lobby: number; dungeon: number; series: number[] } | null>(null);

  // Count-up animation when the listing total first arrives
  useEffect(() => {
    if (marketTotal == null) return;
    const duration = 900; // ms — quick snappy count-up
    const start = performance.now();
    let raf: number;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      setDisplayTotal(Math.round(marketTotal * (1 - Math.pow(1 - p, 3)))); // ease-out cubic
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [marketTotal]);
  const [patch, setPatch] = useState<any>(null);
  const [patchList, setPatchList] = useState<any[]>([]);
  const [watch, setWatch] = useState<WatchEntry[]>([]);
  const [watchPrices, setWatchPrices] = useState<Record<string, number>>({});
  const [verified, setVerified] = useState<{ names: Set<string>; users: Map<string, string> }>({ names: new Set(), users: new Map() });
  useEffect(() => { getVerifiedNames().then(setVerified); }, []);
  const [, forceRender] = useState(0);
  useEffect(() => subscribeCache(() => forceRender(n => n + 1)), []);

  // Load watchlist — localStorage for guests, account copy for signed-in users
  useEffect(() => {
    setWatch(loadWatch());
    syncWatchlist();
    const handler = () => setWatch(loadWatch());
    window.addEventListener('storage', handler);
    window.addEventListener('watchlist-changed', handler);
    return () => { window.removeEventListener('storage', handler); window.removeEventListener('watchlist-changed', handler); };
  }, []);

  // Trade chat preview — latest 8 messages, refreshed every 20s
  const loadChat = async () => {
    try {
      const r = await fetch('/api/ddb/v2/trades/chat?limit=8&locale=en');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      const rows = d.body || [];
      if (seenIds.current.size) {
        const fresh = new Set<number>(rows.filter((m: any) => !seenIds.current.has(m.id)).map((m: any) => m.id));
        if (fresh.size) { setNewIds(fresh); setTimeout(() => setNewIds(new Set<number>()), 1200); }
      }
      rows.forEach((m: any) => seenIds.current.add(m.id));
      setMessages(rows);
      clearErr('chat');
      for (const m of rows) for (const it of m.items || []) fetchItem(it.item_id);
    } catch { markErr('chat'); }
    markDone('chat');
  };
  useEffect(() => {
    loadChat();
    const t = setInterval(() => { if (!document.hidden) loadChat(); }, 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Latest patch + recent patch list
  const loadPatch = async () => {
    try {
      const [cur, list] = await Promise.all([
        fetch('/api/ddb/v2/patches/current').then(r => { if (!r.ok) throw new Error(); return r.json(); }),
        fetch('/api/ddb/v2/patches?limit=5').then(r => { if (!r.ok) throw new Error(); return r.json(); }),
      ]);
      if (cur?.body) setPatch(cur.body);
      if (list?.body) setPatchList(list.body);
      clearErr('patch');
    } catch { markErr('patch'); }
    markDone('patch');
  };
  useEffect(() => { loadPatch(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Server population — live counts plus a ~24h sparkline of players online
  useEffect(() => {
    (async () => {
      try {
        const [cur, hist] = await Promise.all([
          fetch('/api/ddb/v2/population').then(r => { if (!r.ok) throw new Error(); return r.json(); }),
          fetch('/api/ddb/v2/population/history?limit=200').then(r => { if (!r.ok) throw new Error(); return r.json(); }),
        ]);
        const b = cur?.body || {};
        const rows = (hist?.body || [])
          .map((r: any) => ({ t: new Date(r.timestamp).getTime(), n: r.num_online }))
          .filter((r: any) => Number.isFinite(r.t) && Number.isFinite(r.n))
          .sort((a: any, b: any) => a.t - b.t)
          .slice(-96); // last ~24h at 15-minute intervals
        setPop({ online: b.num_online ?? 0, lobby: b.num_lobby ?? 0, dungeon: b.num_dungeon ?? 0, series: rows.map((r: any) => r.n) });
      } catch { /* stat is optional — leave it hidden */ }
    })();
  }, []);

  // Top listings ticker
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/ddb/v2/market?limit=25&sort=created_at:desc&listing_state=active&has_expired=false&locale=en');
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        const rows = (d.body || []).filter((l: any) => l.price > 0 && l.listing_state === 'active' && !l.has_expired);
        setTicker(rows);
        if (d.pagination?.total != null) setMarketTotal(d.pagination.total);
        clearErr('ticker');
        for (const l of rows) if ((l.name || '').startsWith('id.') || !l.name) fetchItem(l.item_id);
      } catch (e) { console.error('ticker fetch failed:', e); markErr('ticker'); }
      markDone('ticker');
    })();
  }, []);

  const watchKey = (w: WatchEntry) => `${w.itemId}|${JSON.stringify(w.attrs || {})}`;

  // Watchlist — fetch lowest ask per entry, filtered by its rolled stats.
  // Refreshes every 60s so target-price hits (and the chime) stay live.
  const loadWatchPrices = async (list: WatchEntry[]) => {
    await Promise.all(list.map(async w => {
      fetchItem(w.itemId);
      const key = watchKey(w);
      try {
        // The market API only supports exact-match attribute filters, so we
        // pull the cheapest listings and match rolled stats client-side.
        const params = new URLSearchParams({ item_id: w.itemId, limit: '50', sort: 'price:asc', locale: 'en', has_expired: 'false', listing_state: 'active' });
        const r = await fetch(`/api/ddb/v2/market?${params}`);
        const d = r.ok ? await r.json() : { body: [] };
        const wanted = Object.entries(w.attrs || {});
        const match = (d.body || []).find((l: any) => {
          const attrs = l.attributes || {};
          return wanted.every(([slug, val]) =>
            Object.keys(attrs).some(k => (k === slug || k.endsWith('_' + slug)) && (attrs[k] ?? -Infinity) >= val));
        });
        const p = match?.price;
        // Only a successful lookup changes the shown ask; when nothing matches
        // any more, clear it so a sold-out item stops showing an old price.
        if (!r.ok) return;
        setWatchPrices(prev => {
          if (p != null) return { ...prev, [key]: p };
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      } catch { /* ignore */ }
    }));
  };
  useEffect(() => {
    loadWatchPrices(watch);
    const t = setInterval(() => { if (!document.hidden) loadWatchPrices(watch); }, 60000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watch]);

  const removeWatch = (key: string) => {
    const next = watch.filter(w => watchKey(w) !== key);
    saveWatch(next);
    setWatch(next);
    window.dispatchEvent(new Event('watchlist-changed'));
  };

  // Highlight trade shorthand (SK, WTS...) with a hover bubble giving its meaning
  const highlight = (text: string, keyBase: string): React.ReactNode[] => {
    const out: React.ReactNode[] = [];
    let last = 0, n = 0;
    for (const m of text.matchAll(TERM_REGEX)) {
      const idx = m.index ?? 0;
      if (idx > last) out.push(text.slice(last, idx));
      const abbr = m[2].toLowerCase();
      out.push(
        <span key={`${keyBase}-t${n++}`} className={`relative group ${TERM_CLASS}`}>
          {m[0]}
          <span className="absolute left-0 bottom-full mb-1.5 hidden group-hover:block w-48 bg-[#14181f] border border-white/20 rounded px-2.5 py-1.5 text-xs text-white/85 font-normal normal-case z-50 pointer-events-none">
            <span className="block font-bold text-[#e6c65a]">{abbr.toUpperCase()}</span>
            {TERMS[abbr]}
          </span>
        </span>
      );
      last = idx + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  };

  const fmtTime = (ts: string) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Discord announcements mirrored from the Skeleton Merchant channel
  const [dcAnn, setDcAnn] = useState<{ id: string; author: string; content: string; image?: string | null; link?: string | null; created_at: number }[]>([]);
  const [canDeleteAnn, setCanDeleteAnn] = useState(false);
  const [me, setMe] = useState<any>(null);
  useEffect(() => { getMe().then(u => { if (u) setMe(u); }).catch(() => {}); }, []);
  const deleteAnnouncement = async (id: string) => {
    try {
      const r = await fetch('/rooms/api/discord/announcements/delete', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }),
      });
      if (r.ok) setDcAnn(prev => prev.filter(a => a.id !== id));
    } catch { /* ignore */ }
  };
  useEffect(() => {
    let cancelled = false;
    fetch('/rooms/api/discord/announcements')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d) return;
        if (d.announcements) setDcAnn(d.announcements);
        if (d.can_delete) setCanDeleteAnn(true);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Pinned release first, then everything by date (Discord items carry a
  // timestamp; static posts carry a YYYY-MM-DD date).
  const feedAll: any[] = [
    ...ANNOUNCEMENTS.map(a => ({ ...a, ts: new Date(a.date + 'T00:00:00Z').getTime() })),
    ...dcAnn.map(a => ({
      key: 'dc-' + a.id, ts: a.created_at, tag: 'Announcement',
      title: a.author || 'Discord', body: a.content, image: a.image || null,
      href: '/announcements/' + a.id, cta: 'Open announcement', pinned: false,
    })),
  ].sort((x, y) => Number(y.pinned) - Number(x.pinned) || y.ts - x.ts);

  // Bulletin post reactions (Discord-style, per post key)
  const [bRx, setBRx] = useState<Record<string, RxList>>({});
  const [rxOpen, setRxOpen] = useState<string | null>(null);
  useEffect(() => {
    const keys = feedAll.map(p => p.key).slice(0, 50);
    if (!keys.length) return;
    let cancelled = false;
    fetch('/rooms/api/bulletin/reactions?keys=' + encodeURIComponent(JSON.stringify(keys)))
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled && d?.reactions) setBRx(d.reactions); })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dcAnn]);

  const toggleRx = async (key: string, emoji: string) => {
    if (!me) return;
    try {
      const r = await fetch('/rooms/api/bulletin/reactions', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, emoji }),
      });
      if (!r.ok) return;
      const d = await r.json();
      setBRx(prev => {
        const full = RX_EMOJIS.map(e => (prev[key] || []).find(x => x.emoji === e) || { emoji: e, count: 0, mine: false });
        const t = full.find(x => x.emoji === emoji)!;
        if (d.added) { t.count += 1; t.mine = true; } else { t.count = Math.max(0, t.count - 1); t.mine = false; }
        return { ...prev, [key]: full };
      });
    } catch { /* ignore */ }
  };

  const rxRow = (key: string) => {
    const list = (bRx[key] || []).filter(r => r.count > 0);
    const pill = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs leading-5 transition-colors ';
    return (
      <div className="flex items-center gap-1.5 pt-1.5 flex-wrap">
        {list.map(r => (
          <button
            key={r.emoji}
            onClick={() => toggleRx(key, r.emoji)}
            title={me ? 'Toggle reaction' : 'Sign in to react'}
            className={pill + (r.mine ? 'border-[#e6c65a]/70 bg-[#e6c65a]/15 text-[#f3dc8a]' : 'border-white/15 bg-white/5 text-white/70 hover:border-white/30')}
          >{r.emoji}{r.count > 1 ? ` ${r.count}` : ''}</button>
        ))}
        {me && (rxOpen === key ? (
          RX_EMOJIS.map(e => (
            <button
              key={e}
              onClick={() => { toggleRx(key, e); setRxOpen(null); }}
              className={pill + 'border-white/15 bg-white/5 text-base hover:border-[#e6c65a]/50 hover:bg-[#e6c65a]/10'}
            >{e}</button>
          ))
        ) : (
          <button
            onClick={() => setRxOpen(key)}
            title="Add reaction"
            className={pill + 'border-dashed border-white/20 text-white/40 hover:border-[#e6c65a]/50 hover:text-[#e6c65a]'}
          >☺</button>
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen p-8 relative">
      {/* Floating gold particles */}
      {Array.from({ length: 22 }, (_, i) => (
        <span
          key={i}
          className="gold-particle"
          style={{
            left: `${(i * 43) % 100}%`,
            width: `${2 + (i % 3)}px`, height: `${2 + (i % 3)}px`,
            animationDuration: `${9 + (i % 7) * 2}s`,
            animationDelay: `${(i * 1.7) % 12}s`,
          }}
        />
      ))}
      <div className="max-w-[1200px] mx-auto relative z-10">
        <Header />
        <header className="mb-10 flex flex-wrap items-center justify-between gap-8">
          <div className="flex-1 min-w-[280px]">
            <p className="text-xs font-semibold tracking-[0.25em] text-green-400" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>DARK AND DARKER MARKET METRIC &amp; GAME COMPANION</p>
            <h1 className="mt-3 text-5xl md:text-6xl font-bold text-[#f3ecd0] leading-tight" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 10px rgba(0,0,0,0.9)' }}>Welcome Veils</h1>
            <p className="mt-4 text-[#aebcb1] max-w-md" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Live listings, trade chat and price checks for every item, straight from the market.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/market" className="px-5 py-3 rounded-lg bg-[#e6c65a] text-[#1a1505] font-bold text-sm">Browse the market</Link>
              <Link href="/item-check" className="px-5 py-3 rounded-lg border border-[#e6c65a]/45 text-[#e6c65a] font-semibold text-sm">Check an item</Link>
              <a href="/rooms/post" className="px-5 py-3 rounded-lg border border-[#e6c65a]/45 text-[#e6c65a] font-semibold text-sm">Add a Custom Room</a>
              <Link href="/kit-builder" className="px-5 py-3 rounded-lg border border-[#e6c65a]/45 text-[#e6c65a] font-semibold text-sm">Create a Kit</Link>
            </div>
            {marketTotal != null && (
              <p className="text-white/60 text-sm mt-5" style={{textShadow: '1px 1px 4px rgba(0,0,0,0.8)'}}>
                <span className="text-yellow-300 font-bold">{displayTotal.toLocaleString()}</span> active listings on the market
              </p>
            )}
            {pop && (
              <p className="text-white/60 text-sm mt-2 flex items-center gap-2" style={{textShadow: '1px 1px 4px rgba(0,0,0,0.8)'}}>
                <span className="text-green-300 font-bold">{pop.online.toLocaleString()}</span> players online
                {pop.series.length > 1 && <PopSpark series={pop.series} />}
                <span className="text-white/30 text-xs">{pop.dungeon.toLocaleString()} in dungeons · {pop.lobby.toLocaleString()} in lobby</span>
              </p>
            )}
          </div>
          <div className="flex-1 min-w-[240px] flex justify-center">
            <img src="/logo.png" alt="Blythar's symbol, the Veil of Serpents" className="w-64 h-64 object-contain" />
          </div>
        </header>

        {/* Big-sales ticker — marquee of the most expensive recent listings */}
        <div className="bb-panel rounded-xl shadow-2xl mb-6 overflow-hidden scale-border">
          <div className="flex items-center justify-between px-4 pt-3 pb-1">
            <h3 className="text-white font-bold">Just Listed <span className="text-white/40 font-normal text-xs">newest listings on the market</span></h3>
          </div>
          <div className="relative h-20 flex items-center" style={{ WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent)', maskImage: 'linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent)' }}>
            {ticker.length === 0 ? (
              <div className="px-4">{done.ticker ? <p className="text-[#e6c65a]/70 italic text-sm">Couldn&apos;t load listings right now. Try again in a moment.</p> : <Loader />}</div>
            ) : (
              <div className="ticker-track flex gap-6 whitespace-nowrap will-change-transform">
                {[...ticker, ...ticker].map((l, i) => {
                  const info = getCachedItem(l.item_id);
                  const name = info?.name || (l.name || '').replace(/^id\.item\./, '').replace(/_\d+$/, '').replace(/_/g, ' ');
                  const rar = (l.rarity || info?.rarity || '').toLowerCase();
                  return (
                    <Link
                      key={`${l.id}-${i}`}
                      href={priceCheckHref(l, rar)}
                      className="flex items-center gap-2 shrink-0 hover:bg-white/5 rounded px-2 py-1"
                    >
                      {(l.icon_url || info?.icon_url) && <img src={l.icon_url || info?.icon_url} className={`w-10 h-10 object-contain icon-halo icon-halo-${rar}`} alt="" />}
                      <div>
                        <p className={`text-sm font-bold capitalize leading-tight ${RARITY_COLORS[rar] || 'text-white'}`}>{name}</p>
                        <p className="text-yellow-300 text-xs font-bold">{l.price?.toLocaleString()}g</p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {/* Trade chat preview — fades at the bottom */}
          <div className="bb-panel rounded-xl p-4 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-white font-bold">Live Trade Chat</h3>
              <Link href="/trade-chat" className="text-yellow-300/80 text-xs hover:text-yellow-300">View all →</Link>
            </div>
            <div className="relative max-h-72 overflow-hidden" style={{ WebkitMaskImage: 'linear-gradient(180deg, #000 60%, transparent)', maskImage: 'linear-gradient(180deg, #000 60%, transparent)' }}>
              <div className="space-y-3">
                {messages.map((msg: any) => {
                  const vkey = (msg.sender || '').toLowerCase();
                  const profileId = verified.users.get(vkey);
                  return (
                  <div key={msg.id} className={newIds.has(msg.id) ? 'msg-new rounded px-1' : ''}>
                    <div className="flex items-baseline gap-2">
                      {profileId ? (
                        <a href={`/rooms/u/${profileId}`} className={`text-[#d4c4a8] font-bold text-sm hover:underline ${nameClass(msg.sender)}`}>{msg.sender}</a>
                      ) : (
                        <span className={`text-[#d4c4a8] font-bold text-sm ${nameClass(msg.sender)}`}>{msg.sender}</span>
                      )}
                      {verified.names.has(vkey) && <span className="text-green-400 text-[10px] font-bold">✓ Verified</span>}
                      <span className="text-white/40 text-xs">{fmtTime(msg.timestamp)}</span>
                    </div>
                    <p className="text-white/85 text-sm leading-snug">
                      {(() => {
                        const parts: React.ReactNode[] = [];
                        const regex = /\[([^\]]+)\]/g;
                        let last = 0, idx = 0, match: RegExpExecArray | null;
                        while ((match = regex.exec(msg.message)) !== null) {
                          if (match.index > last) parts.push(...highlight(msg.message.slice(last, match.index), `${msg.id}-${idx}`));
                          const it = (msg.items || [])[idx++];
                          const info = it ? getCachedItem(it.item_id) : null;
                          const rar = info?.rarity?.toLowerCase() || '';
                          parts.push(
                            <span key={idx} className={`font-bold capitalize ${RARITY_COLORS[rar] || 'text-sky-300'}`}>
                              [{info?.name || (it ? stripP(it.archetype || it.item_id).replace(/^id\.item\./, '').replace(/_\d+$/, '').replace(/_/g, ' ') : match[1])}]
                            </span>
                          );
                          last = match.index + match[0].length;
                        }
                        if (last < msg.message.length) parts.push(...highlight(msg.message.slice(last), `${msg.id}-end`));
                        return parts;
                      })()}
                    </p>
                  </div>
                  );
                })}
                {messages.length === 0 && (errs.chat && done.chat ? (
                  <LoadError compact message="The trade chat feed didn't answer." onRetry={loadChat} />
                ) : done.chat ? <p className="text-white/40 italic text-sm">No chat messages to show right now.</p> : <Loader />)}
              </div>
            </div>
          </div>

          {/* Watchlist */}
          <div className="bb-panel rounded-xl p-4 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-white font-bold flex items-center gap-1.5">
                Watchlist
                <span className="relative group cursor-help text-white/40 hover:text-white text-xs border border-white/30 rounded-full w-4 h-4 inline-flex items-center justify-center">?
                  <span className="absolute left-1/2 -translate-x-1/2 top-full mt-2 hidden group-hover:block bg-[#14181f] border border-white/20 rounded px-3 py-2 text-[11px] text-white/80 font-normal normal-case w-56 z-50 pointer-events-none">
                    Track items from Item Check. The Watch button saves the item, rarity, and your rolled stats — the ask shown is the cheapest live listing matching at least those rolls. Set a target price; when a matching listing drops to it, the row and the Home button flash and a soft bell repeats until you click the row. Signed in, you also get an alert in the bell, by email and on Discord while you're away.
                  </span>
                </span>
              </h3>
              <span className="flex items-center gap-3">
                <Link href="/watchlist/settings" className="text-xs px-2 py-1 rounded border border-yellow-400/50 text-yellow-300 hover:bg-yellow-400/10" title="Email, Discord and sound alerts">Alert settings</Link>
                <span className="text-white/40 text-xs">Add items from Item Check</span>
              </span>
            </div>
            {watch.length === 0 ? (
              <p className="text-white/40 italic text-sm">Nothing watched yet — open an item on Item Check and hit Watch.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {watch.map(w => {
                  const key = watchKey(w);
                  const info = getCachedItem(w.itemId);
                  const ask = watchPrices[key];
                  const under = atTarget(w, ask);
                  const over = w.dir === 'over';
                  return (
                    <div key={key} onClick={() => { if (under) ackWatch(key, ask, over); }} className={`flex items-center gap-3 rounded border px-3 py-2 ${under ? 'border-yellow-400/60 watch-hit cursor-pointer' : 'bg-white/5 border-white/10'}`} title={under ? 'Click to stop the alert sound for this price' : undefined}>
                      {under && <span className="text-yellow-300 font-black text-lg shrink-0" title="Target reached">!</span>}
                      {info?.icon_url && <img src={info.icon_url} className={`w-8 h-8 object-contain icon-halo icon-halo-${w.rarity}`} alt="" />}
                      <div className="min-w-0 flex-1">
                        <p className={`font-bold text-sm capitalize ${RARITY_COLORS[w.rarity] || 'text-white'}`}>{info?.name || w.archetype}</p>
                        {w.attrs && Object.keys(w.attrs).length > 0 && (
                          <p className="text-[#d4b45f]/90 text-[11px] capitalize">
                            {Object.entries(w.attrs).map(([s, v]) => `+${v} ${s.replace(/_/g, ' ')}`).join(', ')}
                          </p>
                        )}
                        <p className="text-white/50 text-xs capitalize flex items-center gap-1">
                          {w.rarity} ·
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const next = watch.map(x => watchKey(x) === key ? { ...x, dir: (over ? 'under' : 'over') as WatchEntry['dir'] } : x);
                              saveWatch(next); setWatch(next);
                            }}
                            className="px-1.5 py-0 rounded border border-white/25 text-white/80 text-[11px] normal-case hover:bg-white/10"
                            title={over ? 'Alerts when the price is at or over your target. Tap for under.' : 'Alerts when the price is at or under your target. Tap for over.'}
                            aria-label={over ? 'Alert when over target, tap to switch to under' : 'Alert when under target, tap to switch to over'}
                          >{over ? 'Over' : 'Under'}</button>
                          <input
                            key={`${key}:${w.target ?? ''}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            placeholder="target"
                            aria-label="Target price in gold"
                            defaultValue={w.target ?? ''}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                            onBlur={(e) => {
                              const raw = e.target.value.trim();
                              const v = raw === '' ? null : Math.round(Number(raw));
                              const target = v != null && Number.isFinite(v) && v > 0 ? v : null;
                              if (target === (w.target ?? null)) return;
                              const next = watch.map(x => watchKey(x) === key ? { ...x, target } : x);
                              saveWatch(next); setWatch(next);
                            }}
                            className="w-20 px-1 py-0 bg-white/10 border border-white/20 rounded text-white text-xs focus:outline-none focus:border-white/40"
                          />g
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`text-sm font-bold ${under ? 'text-green-300' : 'text-yellow-300'}`}>{ask != null ? `${ask.toLocaleString()}g` : '—'}</p>
                        {under && <p className="text-green-400 text-[10px] font-bold">AT TARGET</p>}
                      </div>
                      <button onClick={() => removeWatch(key)} className="text-white/30 hover:text-red-400 text-lg leading-none" title="Remove">×</button>
                    </div>
                  );
                })}
              </div>
            )}
            {watch.length > 0 && (
              <p className="mt-2 text-white/40 text-[11px] leading-snug">
                {me
                  ? <>Target hits also reach your bell and email. For Discord pings, link Discord or add a webhook on <a href="/rooms/account" className="underline hover:text-white/70">your account page</a>.</>
                  : <><a href="/rooms/account" className="underline hover:text-white/70">Sign in</a> to get target hits by email and on Discord, even with this page closed.</>}
              </p>
            )}
          </div>
        </div>

        {CRAFTING_ENABLED && <CraftTicker />}

        {/* Blythar Bulletin: announcement feed — site news and patch notes */}
        <section className="bb-panel rounded-xl shadow-2xl scale-border mt-6 p-4" aria-labelledby="bulletin-title" data-testid="bulletin">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 id="bulletin-title" className="text-[#e6c65a] font-bold text-lg" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif" }}>Blythar Bulletin</h3>
            <div className="flex items-center gap-3">
              <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer" className="text-xs font-bold px-3 py-1.5 rounded-md bg-[#8f9cf5]/20 border border-[#8f9cf5]/50 text-[#b9c2ff] hover:bg-[#8f9cf5]/30 transition-colors">💬 Join our Discord</a>
              <Link href="/changelog" className="text-xs text-[#e6c65a]/80 hover:text-[#e6c65a] underline underline-offset-2">All patch notes</Link>
            </div>
          </div>
          <div className="divide-y divide-white/10">
            {feedAll.map(post => (<div key={post.key}>{post.key.startsWith('dc-') ? (
              <div className="flex items-start gap-3 py-2.5 first:pt-1 last:pb-1">
                <div className="shrink-0 w-20 sm:w-24 pt-0.5">
                  <span className="inline-block text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-green-500/20 text-green-300">{post.tag}</span>
                  <time dateTime={post.date || new Date(post.ts).toISOString().slice(0, 10)} className="block mt-1 text-white/40 text-[11px] leading-tight">{post.date ? formatNoteDate(post.date) : new Date(post.ts).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</time>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-white font-bold leading-snug">{post.title}</p>
                  <div className="text-white/70 text-sm mt-1 line-clamp-4">{renderDiscordMd(post.body)}</div>
                  {post.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={post.image} alt="" loading="lazy" className="mt-2 max-h-56 rounded-lg border border-white/10 object-cover" />
                  )}
                  <Link
                    href={post.href}
                    className="inline-block mt-2 text-xs font-bold px-3 py-1.5 rounded-md bg-[#8f9cf5]/20 border border-[#8f9cf5]/50 text-[#b9c2ff] hover:bg-[#8f9cf5]/30 transition-colors"
                  >{post.cta || 'Open announcement'} →</Link>
                </div>
                {canDeleteAnn && (
                  <button
                    onClick={() => deleteAnnouncement(post.key.slice(3))}
                    title="Delete announcement"
                    className="shrink-0 self-center text-white/30 hover:text-red-400 transition-colors text-sm px-1"
                    aria-label="Delete announcement"
                  >✕</button>
                )}
              </div>
            ) : (
              <Link href={post.href} className="group flex items-start gap-3 py-2.5 first:pt-1 last:pb-1">
                <div className="shrink-0 w-20 sm:w-24 pt-0.5">
                  <span className={`inline-block text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${post.tag === 'Patch Notes' ? 'bg-[#e6c65a]/20 text-[#f3dc8a]' : 'bg-green-500/20 text-green-300'}`}>{post.tag}</span>
                  {post.pinned && <span className="block mt-1 text-[10px] font-bold uppercase text-[#8f9cf5]">Pinned</span>}
                  <time dateTime={post.date || new Date(post.ts).toISOString().slice(0, 10)} className="block mt-1 text-white/40 text-[11px] leading-tight">{post.date ? formatNoteDate(post.date) : new Date(post.ts).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</time>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-white font-bold group-hover:text-[#f3dc8a] transition-colors leading-snug">{post.title}</p>
                  <p className="text-white/55 text-sm mt-0.5 leading-snug line-clamp-2 whitespace-pre-line">{post.body}</p>
                  {post.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={post.image} alt="" loading="lazy" className="mt-1.5 max-h-40 rounded-lg border border-white/10 object-cover" />
                  )}
                </div>
                {canDeleteAnn && post.key.startsWith('dc-') && (
                  <button
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); deleteAnnouncement(post.key.slice(3)); }}
                    title="Delete announcement"
                    className="shrink-0 self-center text-white/30 hover:text-red-400 transition-colors text-sm px-1"
                    aria-label="Delete announcement"
                  >✕</button>
                )}
                <span className="shrink-0 self-center text-[#e6c65a]/60 group-hover:text-[#e6c65a] group-hover:translate-x-0.5 transition-all text-sm" aria-hidden="true">→</span>
              </Link>
            )}
            {rxRow(post.key)}
          </div>))}
          </div>
        </section>

        {/* Latest patch & news */}
        <div className="bb-panel rounded-xl shadow-2xl scale-border mt-6 p-4">
          <h3 className="text-white font-bold mb-3">Latest Patch & News</h3>
          {!patch && patchList.length === 0 ? (
            errs.patch && done.patch ? <LoadError compact message="Patch news didn't load." onRetry={loadPatch} /> : done.patch ? <p className="text-white/40 italic text-sm">Couldn&apos;t load patch news right now.</p> : <Loader />
          ) : (
            <div className="grid md:grid-cols-2 gap-6">
              {patch && (
                <a href={patch.source_url || patch.changelog_url || '#'} target="_blank" rel="noopener noreferrer" className="block group">
                  {patch.image_url && (
                    <img src={patch.image_url} alt={patch.title} className="w-full h-40 object-cover rounded mb-3 opacity-80 group-hover:opacity-100 transition-opacity" />
                  )}
                  <div className="flex items-center gap-2 mb-1">
                    {patch.is_current && <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-green-500/20 text-green-300">Current</span>}
                    <span className="text-white/40 text-xs uppercase">{patch.kind}</span>
                  </div>
                  <p className="text-white font-bold group-hover:text-green-300 transition-colors">{patch.title}</p>
                  <p className="text-white/50 text-xs mt-1">
                    {patch.version || patch.build_version}{patch.released_at ? ` · ${new Date(patch.released_at).toLocaleDateString()}` : ''}
                  </p>
                </a>
              )}
              <div className="space-y-2">
                {patchList.map(p => (
                  <div key={p.slug} className="flex items-center justify-between bg-white/5 border border-white/10 rounded px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-white text-sm font-bold truncate">{p.title}</p>
                      <p className="text-white/40 text-xs">{p.version || p.build_version}{p.released_at ? ` · ${new Date(p.released_at).toLocaleDateString()}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-3">
                      {p.is_current && <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-green-500/20 text-green-300">Current</span>}
                      <span className="text-white/30 text-[10px] uppercase">{p.kind}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
