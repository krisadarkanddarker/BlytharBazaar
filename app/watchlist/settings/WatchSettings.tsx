'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { getMe } from '../../lib/account';
import { soundEnabled, setSoundEnabled } from '../../lib/watchlist';
import { primeAudio, playWatchDing } from '../../lib/ding';

const PREFS_API = '/rooms/api/account/prefs';
type Prefs = { rooms?: boolean; alerts?: boolean; discord?: boolean };

function Toggle({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative shrink-0 w-12 h-7 rounded-full border transition-colors disabled:opacity-40 ${on ? 'bg-yellow-400/80 border-yellow-300' : 'bg-white/10 border-white/25'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-[#14110a] transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}

function Row({ title, body, children }: { title: string; body: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4 py-4 border-b border-white/10 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="text-white font-bold">{title}</p>
        <p className="text-white/60 text-sm mt-0.5">{body}</p>
      </div>
      {children}
    </div>
  );
}

export default function WatchSettings() {
  const [me, setMe] = useState<any>(undefined);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [sound, setSound] = useState(true);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    setSound(soundEnabled());
    getMe().then(u => {
      setMe(u);
      if (!u) return;
      fetch(PREFS_API, { credentials: 'include' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => setPrefs(d?.emailPrefs || {}))
        .catch(() => setPrefs({}));
    });
  }, []);

  const save = async (patch: Prefs) => {
    const next = { ...(prefs || {}), ...patch };
    setPrefs(next);
    setMsg('');
    try {
      const r = await fetch(PREFS_API, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emailPrefs: next }),
      });
      setMsg(r.ok ? 'Saved.' : "Couldn't save. Try again.");
    } catch { setMsg("Couldn't save. Try again."); }
  };

  const signedIn = !!me;
  const emailOn = prefs?.alerts !== false;
  const discordOn = prefs?.discord !== false;

  return (
    <section className="bb-panel rounded-xl shadow-2xl px-4 sm:px-6 py-2">
      <Row title="Sound" body="A soft bell repeats every 20 seconds while a watched item is at your target, until you click that item in your watchlist. Works while the site is open.">
        <Toggle
          label="Sound alerts"
          on={sound}
          onChange={(v) => { setSound(v); setSoundEnabled(v); if (v) { primeAudio(); setTimeout(playWatchDing, 50); } }}
        />
      </Row>
      <Row
        title="Email"
        body={signedIn ? 'An email when a watched item drops to your target, even with the site closed.' : <><a href="/rooms/account" className="underline">Sign in</a> to get emails with the site closed.</>}
      >
        <Toggle label="Email alerts" on={signedIn && emailOn} disabled={!signedIn || prefs == null} onChange={(v) => save({ alerts: v })} />
      </Row>
      <Row
        title="Discord"
        body={signedIn ? <>A Discord message from Skeleton Merchant, and a ping on your webhook if you added one on <a href="/rooms/account" className="underline">your account page</a>.</> : <><a href="/rooms/account" className="underline">Sign in</a> and connect Discord to get Discord alerts.</>}
      >
        <Toggle label="Discord alerts" on={signedIn && discordOn} disabled={!signedIn || prefs == null} onChange={(v) => save({ discord: v })} />
      </Row>
      <p className="text-xs text-white/50 py-3" role="status">{msg || '\u00a0'}</p>
      <p className="text-sm pb-4"><Link href="/" className="text-yellow-300 underline">Back to your watchlist</Link></p>
    </section>
  );
}
