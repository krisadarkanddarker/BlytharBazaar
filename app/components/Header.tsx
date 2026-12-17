'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { getMe, peekMe } from '../lib/account';

const WATCH_KEY = 'krisa_watchlist';
const NAV = [
  { path: '/market', label: 'Live Market' },
  { path: '/trade-chat', label: 'Live Trade Chat' },
  { path: '/item-check', label: 'Item Check' },
  { path: '/kit-builder', label: 'Kit Builder' },
];

// Served by the separate Rooms worker, so these use plain links (a full page load), not Next's <Link>.
const EXTERNAL_NAV = [
  { path: '/rooms', label: 'Rooms' },
];
const ACCOUNT_URL = '/rooms/account';

export default function Header() {
  const pathname = usePathname();
  const [hasAlert, setHasAlert] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const acctRef = useRef<HTMLDivElement>(null);
  // undefined = still checking, null = signed out, object = signed in (shared account on the Rooms worker)
  const [me, setMe] = useState<any>(() => peekMe());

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

  // Close the account dropdown on outside click / Escape
  useEffect(() => {
    if (!acctOpen) return;
    const onDown = (e: MouseEvent) => { if (acctRef.current && !acctRef.current.contains(e.target as Node)) setAcctOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAcctOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [acctOpen]);

  const signOut = async () => {
    try { await fetch('/rooms/api/auth/logout', { method: 'POST', credentials: 'include' }); } catch { /* ignore */ }
    location.href = '/';
  };

  // Poll watchlist targets — flash the Home link when any entry hits its target
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (document.hidden) return;
      try {
        const watch: any[] = JSON.parse(localStorage.getItem(WATCH_KEY) || '[]');
        let hit = false;
        for (const w of watch) {
          if (w.target == null) continue;
          const params = new URLSearchParams({ item_id: w.itemId, limit: '1', sort: 'price:asc', locale: 'en', has_expired: 'false', listing_state: 'active' });
          for (const [slug, val] of Object.entries(w.attrs || {})) params.set(`secondary[${slug}]`, `${val}:9999`);
          const r = await fetch(`/api/ddb/v2/market?${params}`);
          if (!r.ok) continue;
          const d = await r.json();
          const p = d.body?.[0]?.price;
          if (p != null && p <= w.target) { hit = true; break; }
        }
        if (!cancelled) setHasAlert(hit);
      } catch { /* ignore */ }
    };
    check();
    const t = setInterval(check, 30000);
    const onChange = () => check();
    window.addEventListener('watchlist-changed', onChange);
    return () => { cancelled = true; clearInterval(t); window.removeEventListener('watchlist-changed', onChange); };
  }, []);

  const linkClass = (path: string) =>
    `px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${pathname === path ? 'text-[#e6c65a] font-semibold bg-white/5' : 'text-white/70 hover:text-[#e6c65a] hover:bg-white/5'}`;

  const accountName = me ? (me.displayName || 'Account') : 'Sign in';
  const profileUrl = me?.id ? `/rooms/u/${me.id}` : ACCOUNT_URL;

  return (
    <nav className="mb-8 relative z-20" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>
      <div className="rounded-xl bg-[#07110c]/90 border border-[#e6c65a]/20 overflow-hidden" ref={acctRef}>
        {/* Top row: brand + friends + account */}
        <div className="flex items-center justify-between px-4 py-2.5">
          <Link href="/" className={`flex items-center gap-2.5 text-[#e6c65a] font-bold text-xl tracking-wide ${hasAlert ? 'watch-hit rounded px-1' : ''}`} style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif" }} title={hasAlert ? 'A watchlist target was hit' : undefined}>
            <img src="/Blythar.png" alt="" className="w-9 h-9 object-contain" />
            Blythar Bazaar{hasAlert ? ' !' : ''}
          </Link>

          <div className="hidden md:flex items-center gap-1">
            {/* Desktop account */}
            {me !== undefined && me && (
              <a href="/rooms/friends" className="px-3 py-1.5 rounded-md text-white/70 hover:text-[#e6c65a] hover:bg-white/5 text-[15px] font-semibold transition-colors">Friends</a>
            )}
            {me !== undefined && (
              me ? (
                <button
                  onClick={() => setAcctOpen(o => !o)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-md text-[#e6c65a] font-semibold text-[15px] hover:bg-white/5 transition-colors"
                  aria-haspopup="menu" aria-expanded={acctOpen}
                >
                  {me.avatarUrl && <img src={me.avatarUrl} alt="" className="w-6 h-6 rounded-full object-cover border border-[#e6c65a]/40" />}
                  {accountName}
                  <svg className={`w-3 h-3 opacity-60 transition-transform ${acctOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                </button>
              ) : (
                <a href={ACCOUNT_URL} className="px-3 py-1.5 rounded-md text-white/70 hover:text-[#e6c65a] text-[15px] transition-colors">Sign in</a>
              )
            )}
          </div>

          {/* Mobile hamburger */}
          <button
            onClick={() => setMenuOpen(o => !o)}
            className="md:hidden text-[#d4c4a8] p-2 rounded border border-white/10 bg-black/20 hover:bg-black/40"
            aria-label="Toggle menu"
          >
            <div className="space-y-1">
              <span className={`block w-6 h-0.5 bg-current transition-transform ${menuOpen ? 'rotate-45 translate-y-1.5' : ''}`} />
              <span className={`block w-6 h-0.5 bg-current transition-opacity ${menuOpen ? 'opacity-0' : ''}`} />
              <span className={`block w-6 h-0.5 bg-current transition-transform ${menuOpen ? '-rotate-45 -translate-y-1.5' : ''}`} />
            </div>
          </button>
        </div>

        {/* Account dropdown — expands under the header, pushing content down */}
        {me && acctOpen && (
          <div className="hidden md:flex justify-end px-4 pb-2" role="menu">
            <div className="w-52 rounded-lg bg-[#0f1d15] border border-[#e6c65a]/25 shadow-xl py-1.5">
              <a href={profileUrl} className="block px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-[#e6c65a]">View Profile</a>
              <a href={ACCOUNT_URL} className="block px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-[#e6c65a]">Edit Page</a>
              <a href="/rooms/characters" className="block px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-[#e6c65a]">Verified Characters</a>
              <a href="/rooms/kits" className="block px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-[#e6c65a]">Kits</a>
              <div className="my-1 border-t border-white/10" />
              <button onClick={signOut} className="w-full text-left px-4 py-2 text-sm text-white/85 hover:bg-white/5 hover:text-red-300">Sign out</button>
            </div>
          </div>
        )}

        {/* Section links row */}
        <div className="hidden md:flex items-center gap-1 px-3 pb-2.5 overflow-x-auto">
          {NAV.map((n) => (
            <Link key={n.path} href={n.path} className={linkClass(n.path)}>{n.label}</Link>
          ))}
          {EXTERNAL_NAV.map((n) => (
            <a key={n.path} href={n.path} className={linkClass(n.path)}>{n.label}</a>
          ))}
        </div>
      </div>

      {/* Mobile menu */}
      {menuOpen && (
        <div className="md:hidden absolute top-full left-0 right-0 mt-2 mx-4 p-4 rounded border border-white/10 bg-black/90 shadow-2xl">
          {[...NAV, ...EXTERNAL_NAV].map(n => (
            'path' in n && n.path.startsWith('/') && !n.path.startsWith('/rooms')
              ? <Link key={n.path} href={n.path} onClick={() => setMenuOpen(false)} className={`${linkClass(n.path)} block`}>{n.label}</Link>
              : <a key={n.path} href={n.path} onClick={() => setMenuOpen(false)} className={`${linkClass(n.path)} block`}>{n.label}</a>
          ))}
          {me !== undefined && me && (
            <>
              <div className="my-2 border-t border-white/10" />
              <div className="flex items-center gap-2 px-3 py-2 text-[#e6c65a] font-semibold">
                {me.avatarUrl && <img src={me.avatarUrl} alt="" className="w-6 h-6 rounded-full object-cover border border-[#e6c65a]/40" />}
                {accountName}
              </div>
              <a href={profileUrl} onClick={() => setMenuOpen(false)} className={`${linkClass('/rooms/u')} block`}>View Profile</a>
              <a href={ACCOUNT_URL} onClick={() => setMenuOpen(false)} className={`${linkClass('/rooms/account')} block`}>Edit Page</a>
              <a href="/rooms/characters" onClick={() => setMenuOpen(false)} className={`${linkClass('/rooms/characters')} block`}>Verified Characters</a>
              <a href="/rooms/friends" onClick={() => setMenuOpen(false)} className={`${linkClass('/rooms/friends')} block`}>Friends</a>
              <a href="/rooms/kits" onClick={() => setMenuOpen(false)} className={`${linkClass('/rooms/kits')} block`}>Kits</a>
              <button onClick={() => { setMenuOpen(false); signOut(); }} className="block w-full text-left px-3 py-2 text-white/70 hover:text-red-300">Sign out</button>
            </>
          )}
          {me !== undefined && !me && (
            <a href={ACCOUNT_URL} onClick={() => setMenuOpen(false)} className={`${linkClass('/rooms/account')} block`}>Sign in</a>
          )}
        </div>
      )}
    </nav>
  );
}
