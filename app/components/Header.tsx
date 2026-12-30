'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getMe, peekMe } from '../lib/account';
import { nameClass } from '../lib/names';
import { loadWatch, watchKey, isAcked, pruneAcked, soundEnabled, atTarget, HITS_KEY } from '../lib/watchlist';
import { primeAudio, playWatchDing } from '../lib/ding';
import { CRAFTING_ENABLED } from '../lib/features';

const BELL_EVERY_MS = 20000; // soft repeat until the hit row is clicked
const NAV: { path: string; label: string; beta?: boolean }[] = [
  { path: '/market', label: 'Live Market' },
  { path: '/trade-chat', label: 'Live Trade Chat' },
  { path: '/item-check', label: 'Item Check' },
  { path: '/quests', label: 'Quest Log' },
  { path: '/kits', label: 'Kits' },
  { path: '/sim', label: 'Sim', beta: true },
  { path: '/map', label: 'Map' },
  { path: '/compendium', label: 'Compendium' },
  { path: '/crafting', label: 'Crafting', beta: true },
].filter(n => CRAFTING_ENABLED || n.path !== '/crafting');

// Served by the separate Rooms worker, so these use plain links (a full page load), not Next's <Link>.
const EXTERNAL_NAV = [
  { path: '/rooms', label: 'Rooms' },
];
const ACCOUNT_URL = '/rooms/account';

export default function Header() {
  const pathname = usePathname();
  const [hits, setHits] = useState<{ key: string; price: number; over: boolean }[]>([]);
  const [ackTick, setAckTick] = useState(0);
  const hasAlert = hits.length > 0;
  const [unread, setUnread] = useState(0);
  // undefined = still checking, null = signed out, object = signed in (shared account on the Rooms worker)
  // Starts as "still checking" on the server and the first client render so the
  // two match (reading sessionStorage during render caused React error #418 on
  // full page loads); the cached user is filled in before the first paint.
  const [me, setMe] = useState<any>(undefined);
  useLayoutEffect(() => { const cached = peekMe(); if (cached !== undefined) setMe(cached); }, []);
  // Tap-to-open for the account menu: phones have no hover, and iOS doesn't focus a tapped button.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // Phones: the section links fold behind a Menu button so they don't fill the top of every page.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  useEffect(() => {
    let cancelled = false;
    const check = () => {
      if (document.hidden) return;
      getMe().then(u => { if (!cancelled && u !== undefined) setMe(u); });
    };
    check();
    const onFocus = () => check();
    window.addEventListener('focus', onFocus);
    return () => { cancelled = true; window.removeEventListener('focus', onFocus); };
  }, []);

  // Poll the rooms notifications feed for the unread badge (bell lives here too).
  useEffect(() => {
    if (!me) { setUnread(0); return; }
    let cancelled = false;
    const check = () => {
      if (document.hidden) return;
      fetch('/rooms/api/me/notifications?unread=1', { credentials: 'include' })
        .then(r => r.ok ? r.json() : null)
        .then(d => { if (!cancelled && d) setUnread(d.unread || 0); })
        .catch(() => {});
    };
    check();
    const t = setInterval(check, 60000);
    const onFocus = () => check();
    window.addEventListener('focus', onFocus);
    return () => { cancelled = true; clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [me?.id]);

  const signOut = async () => {
    try { await fetch('/rooms/api/auth/logout', { method: 'POST', credentials: 'include' }); } catch { /* ignore */ }
    location.href = '/';
  };

  // Poll watchlist targets: the Home link flashes while any entry is at its
  // target, and a soft bell repeats until that row is clicked on the home page.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (document.hidden) return;
      try {
        const found: { key: string; price: number; over: boolean }[] = [];
        for (const w of loadWatch()) {
          if (w.target == null) continue;
          // The market API only supports exact-match attribute filters, so we
          // pull the cheapest listings and match rolled stats client-side —
          // same approach as the home page watchlist.
          const params = new URLSearchParams({ item_id: w.itemId, limit: '50', sort: 'price:asc', locale: 'en', has_expired: 'false', listing_state: 'active' });
          const r = await fetch(`/api/ddb/v2/market?${params}`);
          if (!r.ok) continue;
          const d = await r.json();
          const wanted = Object.entries(w.attrs || {});
          const match = (d.body || []).find((l: any) => {
            const attrs = l.attributes || {};
            return wanted.every(([slug, val]: [string, any]) =>
              Object.keys(attrs).some(k => (k === slug || k.endsWith('_' + slug)) && (attrs[k] ?? -Infinity) >= val));
          });
          const p = match?.price;
          if (atTarget(w, p)) found.push({ key: watchKey(w), price: p, over: w.dir === 'over' });
        }
        if (cancelled) return;
        pruneAcked(found.map(f => f.key));
        try { localStorage.setItem(HITS_KEY, JSON.stringify({ at: Date.now(), hits: found })); } catch { /* ignore */ }
        setHits(found);
      } catch { /* ignore */ }
    };
    check();
    const t = setInterval(check, 60000);
    const onChange = () => check();
    const onAck = () => setAckTick(n => n + 1);
    window.addEventListener('watchlist-changed', onChange);
    window.addEventListener('watch-alerts-changed', onAck);
    return () => { cancelled = true; clearInterval(t); window.removeEventListener('watchlist-changed', onChange); window.removeEventListener('watch-alerts-changed', onAck); };
  }, []);

  // Browsers only play sound after the page has been tapped or clicked once.
  useEffect(() => {
    const prime = () => primeAudio();
    document.addEventListener('pointerdown', prime, { once: true });
    return () => document.removeEventListener('pointerdown', prime);
  }, []);

  const ringing = hits.some(h => !isAcked(h.key, h.price, h.over));
  useEffect(() => {
    if (!ringing || !soundEnabled()) return;
    playWatchDing();
    const t = setInterval(() => { if (!document.hidden && soundEnabled()) playWatchDing(); }, BELL_EVERY_MS);
    return () => clearInterval(t);
  }, [ringing, ackTick]);

  const linkClass = (path: string) =>
    `px-3 sm:px-4 md:px-2.5 py-2 rounded-md transition-colors whitespace-nowrap text-base sm:text-lg md:text-base ${pathname === path ? 'text-[#e6c65a] font-semibold bg-white/5' : 'text-white/70 hover:text-[#e6c65a] hover:bg-white/5'}`;

  const accountName = me ? (me.displayName || 'Account') : 'Sign in';
  const profileUrl = me?.id ? `/rooms/u/${me.id}` : ACCOUNT_URL;

  return (
    <nav className="mb-8 relative z-20" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>
      <div className="rounded-xl bg-[#07110c]/90 border border-[#e6c65a]/20">
        {/* Top row: brand + friends + account — wraps/squishes on small screens */}
        <div className="flex items-center justify-between flex-wrap gap-x-3 gap-y-1 px-4 sm:px-5 py-2 min-h-[60px]">
          <Link href="/" className="flex items-center gap-3 text-[#e6c65a] font-bold text-2xl sm:text-3xl tracking-wide" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif" }}>
            <img src="/logo.png" alt="" className="w-12 h-12 object-contain" />
            Blythar Bazaar
          </Link>

          <div className="flex items-center gap-1 flex-wrap justify-end">
            {/* About — always visible, sits left of the notifications bell */}
            <Link href="/about" className="px-3 py-2 rounded-md text-white/70 hover:text-[#e6c65a] hover:bg-white/5 text-base sm:text-lg transition-colors">About</Link>
            {/* Account */}
            {me !== undefined && me && (
              <>
                <a href="/rooms/notifications" title="Notifications" className="relative px-2.5 py-2 rounded-md text-white/70 hover:text-[#e6c65a] hover:bg-white/5 transition-colors" aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}>
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
                  {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[20px] h-[20px] px-1 rounded-full bg-[#e8c35a] text-[#14110a] text-xs font-bold flex items-center justify-center">{unread > 99 ? '99+' : unread}</span>}
                </a>
                <a href="/rooms/friends" className="px-3 py-2 rounded-md text-white/70 hover:text-[#e6c65a] hover:bg-white/5 text-base sm:text-lg font-semibold transition-colors">Friends</a>
              </>
            )}
            {me !== undefined && (
              me ? (
                <div className="relative group" ref={menuRef}>
                  <button
                    className="flex items-center gap-2 px-3 py-2 rounded-md text-[#e6c65a] font-semibold text-base sm:text-lg hover:bg-white/5 transition-colors"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen(o => !o)}
                  >
                    {me.avatarUrl && <img src={me.avatarUrl} alt="" className="w-8 h-8 rounded-full object-cover border border-[#e6c65a]/40" />}
                    <span className={`max-w-[34vw] truncate ${nameClass(accountName)}`}>{accountName}</span>
                    <svg className="w-3 h-3 opacity-60 transition-transform group-hover:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                  </button>
                  {/* Hover dropdown — floats over the page, doesn't push content down */}
                  <div className={`${menuOpen ? 'block' : 'hidden'} group-hover:block group-focus-within:block absolute right-0 top-full pt-1 z-50`}>
                  <div className="w-52 rounded-lg bg-[#0f1d15] border border-[#e6c65a]/25 shadow-xl py-1.5" role="menu">
                    <a href={profileUrl} className="block px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-[#e6c65a]">View Profile</a>
                    <a href={ACCOUNT_URL} className="block px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-[#e6c65a]">Edit Page</a>
                    <a href="/rooms/characters" className="block px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-[#e6c65a]">Verified Characters</a>
                    <a href="/community-kits" className="block px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-[#e6c65a]">Kits</a>
                    <div className="my-1 border-t border-white/10" />
                    <button onClick={signOut} className="w-full text-left px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-red-300">Sign out</button>
                  </div>
                  </div>
                </div>
              ) : (
                <a href={ACCOUNT_URL} className="px-3 py-2 rounded-md text-white/70 hover:text-[#e6c65a] text-base sm:text-lg transition-colors">Sign in</a>
              )
            )}
            {/* Phones only: opens the section links below */}
            <button
              type="button"
              className={`md:hidden flex items-center gap-2 px-3 py-2 rounded-md border border-[#e6c65a]/30 text-base transition-colors ${navOpen ? 'text-[#e6c65a] bg-white/5' : 'text-white/80 hover:text-[#e6c65a]'} ${hasAlert && !navOpen ? 'watch-hit text-[#e6c65a]' : ''}`}
              aria-expanded={navOpen}
              aria-controls="bb-section-links"
              aria-label={hasAlert ? 'Menu, a watched item is at your target price' : 'Menu'}
              onClick={() => setNavOpen(o => !o)}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                {navOpen
                  ? <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
                  : <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
              Menu{hasAlert && !navOpen ? ' !' : ''}
            </button>
          </div>

        </div>

        {/* Section links row — one line where it fits, wrapping (never scrolling sideways) on narrower desktop pages; on phones a two-column list behind the Menu button */}
        <div id="bb-section-links" className={`${navOpen ? 'grid' : 'hidden'} grid-cols-2 md:flex md:flex-wrap md:items-center gap-x-1 gap-y-0.5 px-3 sm:px-4 pb-2.5 md:min-h-[44px]`}>
          <Link
            href="/"
            className={`${linkClass('/')} ${hasAlert ? 'watch-hit text-[#e6c65a]' : ''}`}
            title={hasAlert ? 'A watched item is at your target price' : 'Home'}
            aria-label={hasAlert ? 'Home, a watched item is at your target price' : 'Home'}
          >Home{hasAlert ? ' !' : ''}</Link>
          {NAV.map((n) => (
            <Link key={n.path} href={n.path} className={linkClass(n.path)}>
              {n.label}
              {/* Same red tilted "Beta" stamp as the map page title, sized for the menu */}
              {n.beta && (
                <span aria-label="Beta" className="inline-block ml-1.5 align-middle px-1 py-px border border-[#ef4444] rounded-sm text-[#ef4444] text-[9px] font-extrabold uppercase tracking-[0.15em] leading-none select-none" style={{ transform: 'rotate(-12deg)', fontFamily: 'Inter, system-ui, sans-serif', textShadow: 'none', background: 'rgba(0,0,0,0.35)' }}>Beta</span>
              )}
            </Link>
          ))}
          {EXTERNAL_NAV.map((n) => (
            <a key={n.path} href={n.path} className={linkClass(n.path)}>{n.label}</a>
          ))}
        </div>
      </div>
    </nav>
  );
}
