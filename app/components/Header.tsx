'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getMe, peekMe } from '../lib/account';

const WATCH_KEY = 'krisa_watchlist';
const NAV = [
  { path: '/', label: 'Home' },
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

  const linkClass = (path: string, mobile = false) =>
    `transition-colors ${pathname === path ? 'text-[#e6c65a] font-semibold' : 'text-white/70 hover:text-[#e6c65a]'} ${mobile ? 'block py-2' : 'px-3 py-2 border-b-2 ' + (pathname === path ? 'border-[#e6c65a]' : 'border-transparent')}`;

  return (
    <nav className="mb-8 relative z-20" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>
      <div className="flex items-center justify-between max-w-[1200px] mx-auto px-5 py-3 rounded-xl bg-[#07110c]/90 border border-[#e6c65a]/20">
        <Link href="/" className="flex items-center gap-2.5 text-[#e6c65a] font-bold text-xl tracking-wide" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif" }}>
          <img src="/Blythar.png" alt="" className="w-9 h-9 object-contain" />
          Blythar Bazaar
        </Link>

        {/* Desktop nav */}
        <div className="hidden md:flex items-center gap-1 text-[15px]">
          {NAV.map((n) => (
            <span key={n.path} className="flex items-center">
              {n.path === '/' ? (
                <Link
                  href="/"
                  className={`${linkClass('/')} ${hasAlert ? 'text-yellow-300 font-bold watch-hit rounded px-2' : ''}`}
                >
                  Home{hasAlert ? ' !' : ''}
                </Link>
              ) : (
                <Link href={n.path} className={linkClass(n.path)}>{n.label}</Link>
              )}
            </span>
          ))}
          {EXTERNAL_NAV.map((n) => (
            <span key={n.path} className="flex items-center">
              <a href={n.path} className={linkClass(n.path)}>{n.label}</a>
            </span>
          ))}
          {me !== undefined && (
            <span className="flex items-center">
              <a href={ACCOUNT_URL} className={`${linkClass('/rooms/account')} inline-flex items-center gap-2 ${me ? 'text-[#e6c65a] font-semibold' : ''}`}>
                {me?.avatarUrl && <img src={me.avatarUrl} alt="" className="w-6 h-6 rounded-full object-cover border border-[#e6c65a]/40" />}
                {me ? (me.displayName || 'Account') : 'Sign in'}
              </a>
            </span>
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

      {/* Mobile menu */}
      {menuOpen && (
        <div className="md:hidden absolute top-full left-0 right-0 mt-2 mx-4 p-4 rounded border border-white/10 bg-black/90 shadow-2xl">
          {NAV.map(n => (
            <Link
              key={n.path}
              href={n.path}
              onClick={() => setMenuOpen(false)}
              className={n.path === '/' && hasAlert ? `${linkClass(n.path, true)} text-yellow-300 font-bold` : linkClass(n.path, true)}
            >
              {n.path === '/' && hasAlert ? `Home !` : n.label}
            </Link>
          ))}
          {EXTERNAL_NAV.map(n => (
            <a key={n.path} href={n.path} onClick={() => setMenuOpen(false)} className={linkClass(n.path, true)}>{n.label}</a>
          ))}
          {me !== undefined && (
            <a href={ACCOUNT_URL} onClick={() => setMenuOpen(false)} className={`${linkClass('/rooms/account', true)} inline-flex items-center gap-2 ${me ? 'text-[#e6c65a] font-semibold' : ''}`}>
              {me?.avatarUrl && <img src={me.avatarUrl} alt="" className="w-6 h-6 rounded-full object-cover border border-[#e6c65a]/40" />}
              {me ? (me.displayName || 'Account') : 'Sign in'}
            </a>
          )}
        </div>
      )}
    </nav>
  );
}
