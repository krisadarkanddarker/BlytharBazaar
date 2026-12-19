'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Header from '../../components/Header';
import Loader from '../../components/Loader';
import { getMe } from '../../lib/account';
import { getAccountData } from '../../lib/accountData';
import { parseSimSide, sendKitToSim, type SimSide } from '../../lib/simPick';

// Kits saved to the account from the Kit Builder ("Save kit"), stored under
// account data key 'kits'. Opened from the Combat Sim with ?pick=atk|def.
type SavedKit = { name: string; kit: string; cls: string };

export default function SavedKitsPicker() {
  const [side, setSide] = useState<SimSide>('atk');
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [kits, setKits] = useState<SavedKit[] | null>(null);
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');

  useEffect(() => {
    setSide(parseSimSide(new URLSearchParams(window.location.search).get('pick')) || 'atk');
    getMe().then(u => {
      setSignedIn(!!u);
      if (!u) { setKits([]); return; }
      getAccountData<SavedKit[]>('kits').then(d => setKits(Array.isArray(d) ? d.filter(k => k && k.kit) : []));
    });
  }, []);

  const classes = useMemo(() => [...new Set((kits || []).map(k => k.cls).filter(Boolean))].sort(), [kits]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (kits || [])
      .filter(k => (!cls || k.cls === cls) && (!t || k.name.toLowerCase().includes(t)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [kits, q, cls]);

  const inputCls = 'px-3 py-2 bg-[#0a1610] border border-[#e8c35a]/40 rounded-lg text-sm text-[#f3ead2] placeholder-white/30 focus:outline-none focus:border-[#e8c35a]';

  return (
    <div className="min-h-screen p-3 sm:p-8" style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <div className="max-w-[1200px] mx-auto relative z-10">
        <Header />
        <header className="mb-6 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>My Saved Kits</h1>
          <p className="text-[#d4b45f] italic mb-4" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Pick a kit for the Combat Sim {side === 'atk' ? '(your build)' : '(target)'}</p>
          <Link href="/sim" className="inline-block px-5 py-2 rounded border border-[#8f9cf5]/40 bg-[#8f9cf5]/10 text-[#b9c2ff] text-sm font-bold hover:bg-[#8f9cf5]/20 transition-colors">Back to the sim</Link>
        </header>

        {signedIn && kits && kits.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2 mb-6">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name…" className={`${inputCls} w-56`} />
            <select value={cls} onChange={e => setCls(e.target.value)} className={inputCls}>
              <option value="">All classes</option>
              {classes.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        )}

        {kits === null ? (
          <div className="text-center py-10"><Loader /></div>
        ) : !signedIn ? (
          <p className="text-center text-white/50 italic">Saved kits live on your account. <a href="/rooms/account" className="text-[#e6c65a] underline not-italic">Sign in</a> to see them.</p>
        ) : kits.length === 0 ? (
          <p className="text-center text-white/40 italic">No saved kits yet. Build one in the <Link href="/kit-builder" className="text-[#e6c65a] underline not-italic">Kit Builder</Link> and press Save kit.</p>
        ) : shown.length === 0 ? (
          <p className="text-center text-white/40 italic">No saved kits match those filters.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {shown.map(k => (
              <button key={k.name} onClick={() => sendKitToSim(side, k.kit, k.name, 'builder')}
                className="bb-panel bb-card p-4 flex items-center gap-3 text-left cursor-pointer">
                <div className="min-w-0 flex-1">
                  <p className="text-[#f3ecd0] font-bold text-sm truncate">{k.name}</p>
                  <p className="text-white/50 text-xs truncate">{k.cls || 'Kit'}</p>
                </div>
                <span className="shrink-0 px-3 py-1.5 rounded bg-[#e6c65a]/15 border border-[#e6c65a]/40 text-[#f3dc8a] text-xs font-bold">Use in sim</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
