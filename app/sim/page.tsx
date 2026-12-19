'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import Header from '../components/Header';
import Loader from '../components/Loader';
import {
  loadKitProfile, loadMonsters, swingDamage, hitsToKill, estFightSeconds,
  nextBreakpoint, type CombatProfile, type MonsterProfile, type HitZone,
} from '../lib/combat';
import { decodeKitPayload } from '../lib/kitPayload';
import { SIM_PICK_KEY, SIM_STATE_KEY, type SimSide } from '../lib/simPick';

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";
const GRADES = ['common', 'elite', 'nightmare'] as const;
const GRADE_LABEL: Record<string, string> = { common: 'Common', elite: 'Elite', nightmare: 'Nightmare' };
const ZONE_LABEL: Record<HitZone, string> = { body: 'Body', head: 'Head', limb: 'Limb' };

type KitSel = { source: 'url' | 'builder' | 'community'; encoded: string; label: string } | null;

function extractKitParam(input: string): string | null {
  const t = input.trim();
  if (!t) return null;
  // Full URL like /kit-builder?kit=XYZ or /community-kits/<id>
  try {
    const u = new URL(t, 'https://x');
    const k = u.searchParams.get('kit');
    if (k) return k;
  } catch { /* not a url */ }
  // Raw payload
  if (decodeKitPayload(t)) return t;
  if (decodeKitPayload(encodeURIComponent(t))) return encodeURIComponent(t);
  return null;
}

function KitLoader({ side, pickSide, sel, onPick }: { side: string; pickSide: SimSide; sel: KitSel; onPick: (k: KitSel) => void }) {
  const [input, setInput] = useState('');
  const [err, setErr] = useState('');

  const apply = (encoded: string | null, label: string, source: 'url' | 'builder' | 'community') => {
    if (!encoded) { setErr('Could not read that kit link.'); return; }
    setErr('');
    onPick({ source, encoded, label });
  };

  const paste = () => apply(extractKitParam(input), input.slice(0, 40) || 'Pasted kit', 'url');

  const useBuilder = () => {
    try {
      const enc = localStorage.getItem('kb_last_kit');
      if (!enc) { setErr('No saved builder kit found — build one first.'); return; }
      apply(enc, 'My builder kit', 'builder');
    } catch { setErr('No saved builder kit found — build one first.'); }
  };

  return (
    <div className="bb-panel rounded-xl p-4">
      <h3 className="text-[#e6c65a] font-bold text-sm uppercase tracking-wider mb-2">{side}</h3>
      {sel ? (
        <div className="flex items-center gap-2 mb-3">
          <p className="text-white/80 text-sm flex-1 truncate">{sel.label}</p>
          <button onClick={() => onPick(null)} className="text-xs text-white/40 hover:text-white/70 underline">Change</button>
        </div>
      ) : (
        <>
          <div className="flex gap-1.5 mb-2">
            <input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && paste()}
              placeholder="Paste a kit link or share code…"
              className="flex-1 min-w-0 px-2.5 py-1.5 bg-white/5 border border-white/15 rounded-lg text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#e6c65a]/50" />
            <button onClick={paste} className="px-3 py-1.5 rounded-lg bg-[#e6c65a]/15 border border-[#e6c65a]/40 text-[#f3dc8a] text-xs font-bold hover:bg-[#e6c65a]/25 shrink-0">Load</button>
          </div>
          <button onClick={useBuilder} className="w-full mb-2 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-white/75 text-xs font-bold hover:bg-white/10 transition-colors">Use my Kit Builder kit</button>
          <div className="grid grid-cols-2 gap-1.5">
            <Link href={`/sim/saved-kits?pick=${pickSide}`} className="px-3 py-1.5 rounded-lg border border-[#e6c65a]/30 bg-[#e6c65a]/[0.06] text-[#f3dc8a] text-xs font-bold text-center hover:bg-[#e6c65a]/15 transition-colors">My saved kits</Link>
            <Link href={`/community-kits?pick=${pickSide}`} className="px-3 py-1.5 rounded-lg border border-[#bea8f2]/40 bg-[#bea8f2]/10 text-[#bea8f2] text-xs font-bold text-center hover:bg-[#bea8f2]/20 transition-colors">Community kits</Link>
          </div>
        </>
      )}
      {err && <p className="text-red-300/80 text-xs mt-1">{err}</p>}
    </div>
  );
}

function ResultRow({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 border-b border-white/5 last:border-0">
      <span className="text-white/55 text-xs">{label}</span>
      <span className="text-right">
        <span className="text-[#f3ecd0] font-bold text-sm tabular-nums">{value}</span>
        {sub && <span className="block text-white/40 text-[10px]">{sub}</span>}
      </span>
    </div>
  );
}

function SimPage() {
  const params = useSearchParams();
  const [atkSel, setAtkSel] = useState<KitSel>(null);
  const [defSel, setDefSel] = useState<KitSel>(null);
  const [atk, setAtk] = useState<CombatProfile | null>(null);
  const [defKit, setDefKit] = useState<CombatProfile | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [monsters, setMonsters] = useState<MonsterProfile[] | null>(null);
  const [mob, setMob] = useState<MonsterProfile | null>(null);
  const [mobQ, setMobQ] = useState('');
  const [defMode, setDefMode] = useState<'monster' | 'kit'>('monster');
  const [weaponIdx, setWeaponIdx] = useState(0);
  const [dmgRoll, setDmgRoll] = useState<number | null>(null);
  const [zone, setZone] = useState<HitZone>('body');

  // Deep links: ?kit= / ?defkit= / ?mob=. With none, pick up where this tab
  // left off (a trip to a kit picker page), then apply the kit it picked.
  const pendingMob = React.useRef<string | null>(null);
  useEffect(() => {
    const k = params.get('kit');
    const d = params.get('defkit');
    let m = params.get('mob');
    let mode: 'monster' | 'kit' | null = null;
    if (k) setAtkSel({ source: 'url', encoded: k, label: 'Linked kit' });
    if (d) { setDefSel({ source: 'url', encoded: d, label: 'Linked kit' }); mode = 'kit'; }
    if (!k && !d && !m) {
      try {
        const st = JSON.parse(sessionStorage.getItem(SIM_STATE_KEY) || 'null');
        if (st?.atk?.encoded) setAtkSel(st.atk);
        if (st?.def?.encoded) setDefSel(st.def);
        if (st?.defMode === 'kit' || st?.defMode === 'monster') mode = st.defMode;
        if (typeof st?.mob === 'string') m = st.mob;
      } catch { /* ignore */ }
    }
    try {
      const pick = JSON.parse(sessionStorage.getItem(SIM_PICK_KEY) || 'null');
      sessionStorage.removeItem(SIM_PICK_KEY);
      if (pick?.encoded && (pick.side === 'atk' || pick.side === 'def')) {
        const sel: KitSel = { source: pick.source === 'builder' ? 'builder' : 'community', encoded: pick.encoded, label: String(pick.label || 'Picked kit') };
        if (pick.side === 'atk') setAtkSel(sel);
        else { setDefSel(sel); mode = 'kit'; }
      }
    } catch { /* ignore */ }
    if (mode) setDefMode(mode);
    if (m) {
      pendingMob.current = m;
      loadMonsters().then(list => {
        const found = list.find(x => x.id === m);
        if (found) { setMob(found); if (!mode) setDefMode('monster'); }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Remember this tab's selections so the kit picker pages can come back to them.
  useEffect(() => {
    try {
      sessionStorage.setItem(SIM_STATE_KEY, JSON.stringify({ atk: atkSel, def: defSel, defMode, mob: mob?.id ?? pendingMob.current }));
    } catch { /* ignore */ }
  }, [atkSel, defSel, defMode, mob]);

  useEffect(() => { loadMonsters().then(setMonsters).catch(() => setMonsters([])); }, []);

  useEffect(() => {
    if (!atkSel) { setAtk(null); return; }
    let cancelled = false;
    loadKitProfile(atkSel.encoded, atkSel.label).then(p => { if (!cancelled) setAtk(p); })
      .catch(() => { if (!cancelled) setLoadErr('Could not load that kit.'); });
    setWeaponIdx(0); setDmgRoll(null);
    return () => { cancelled = true; };
  }, [atkSel]);

  useEffect(() => {
    if (!defSel || defMode !== 'kit') { setDefKit(null); return; }
    let cancelled = false;
    loadKitProfile(defSel.encoded, defSel.label).then(p => { if (!cancelled) setDefKit(p); })
      .catch(() => { if (!cancelled) setLoadErr('Could not load the defender kit.'); });
    return () => { cancelled = true; };
  }, [defSel, defMode]);

  // Monster search
  const mobGroups = useMemo(() => {
    if (!monsters) return [];
    const q = mobQ.trim().toLowerCase();
    const groups = new Map<string, MonsterProfile[]>();
    for (const m of monsters) {
      const key = m.archetype || m.name;
      const g = groups.get(key) || [];
      g.push(m); groups.set(key, g);
    }
    return [...groups.entries()]
      .filter(([key, g]) => !q || key.toLowerCase().includes(q) || g[0].name.toLowerCase().includes(q))
      .sort((a, b) => a[1][0].name.localeCompare(b[1][0].name))
      .map(([key, g]) => ({
        key, name: g[0].name, iconUrl: g[0].iconUrl,
        grades: GRADES.map(gr => g.find(x => x.grade === gr)).filter(Boolean) as MonsterProfile[],
      }));
  }, [monsters, mobQ]);

  const weapon = atk?.weapons[Math.min(weaponIdx, Math.max(0, (atk?.weapons.length ?? 1) - 1))] || null;
  const dmg = dmgRoll ?? weapon?.dmgMax ?? 0;

  const result = useMemo(() => {
    if (!atk || !weapon) return null;
    const target = defMode === 'monster' ? mob : defKit;
    if (!target) return null;
    const isMob = defMode === 'monster';
    const targetHp = isMob ? (target as MonsterProfile).hp : (target as CombatProfile).hp;
    const targetPdr = isMob ? (target as MonsterProfile).physDR : (target as CombatProfile).pdr;
    const targetName = isMob ? `${(target as MonsterProfile).name} (${GRADE_LABEL[(target as MonsterProfile).grade] || (target as MonsterProfile).grade})` : (target as CombatProfile).label;
    const vsUndead = isMob && (target as MonsterProfile).isUndead;
    const vsDemon = isMob && (target as MonsterProfile).isDemon;
    const projDR = isMob
      ? (weapon.projectile ? (target as MonsterProfile).projDR : 0)
      : ((weapon.projectile ? (target as CombatProfile).projDR : 0) + (zone === 'head' ? (target as CombatProfile).headshotDR : 0));

    const hit = swingDamage(atk, dmg, targetPdr, zone, vsUndead, vsDemon, projDR);
    const hits = hitsToKill(targetHp, hit);
    const ttk = estFightSeconds(hits, atk.actionSpeed);
    const bp = nextBreakpoint(atk, Math.ceil(dmg), targetHp, targetPdr, zone, vsUndead, vsDemon, weapon.dmgMax, projDR);

    // Incoming damage
    const incDmg = isMob ? (target as MonsterProfile).physDmg * (1 - atk.pdr / 100) : swingDamage(defKit!, defKit!.weapons[0]?.dmgMax ?? 0, atk.pdr, 'body', false, false);
    const incHits = hitsToKill(atk.hp, incDmg);

    return { hit, hits, ttk, bp, targetName, targetPdr, incDmg, incHits, vsUndead, vsDemon };
  }, [atk, weapon, dmg, zone, defMode, mob, defKit]);

  const fmtPct = (v: number) => `${Math.round(v * 10) / 10}%`;

  return (
    <div className="min-h-screen p-3 sm:p-8">
      <div className="max-w-[1100px] mx-auto relative z-10">
        <Header />
        <header className="mb-6 text-center">
          <p className="text-xs font-semibold tracking-[0.25em] text-green-400" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>BLYTHAR BAZAAR</p>
          <h1 className="mt-2 text-4xl sm:text-5xl font-bold text-[#f3ecd0] inline-block" style={{ fontFamily: serif, textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>
            Combat Sim
            <span aria-label="Beta" className="inline-block ml-2 align-middle px-1.5 py-0.5 border border-[#ef4444] rounded-sm text-[#ef4444] text-[10px] font-extrabold uppercase tracking-[0.15em] leading-none select-none" style={{ transform: 'rotate(-12deg)', fontFamily: 'Inter, system-ui, sans-serif', textShadow: 'none', background: 'rgba(0,0,0,0.35)' }}>Beta</span>
          </h1>
          <p className="mt-2 text-[#d4b45f] italic" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Load a kit, pick a target, see the math.</p>
        </header>

        {loadErr && <p className="text-red-300 text-sm text-center mb-3">{loadErr}</p>}

        <div className="grid md:grid-cols-2 gap-4 mb-5">
          <KitLoader side="Your build" pickSide="atk" sel={atkSel} onPick={setAtkSel} />
          <div className="bb-panel rounded-xl p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[#e6c65a] font-bold text-sm uppercase tracking-wider">Target</h3>
              <div className="flex gap-1">
                {(['monster', 'kit'] as const).map(m => (
                  <button key={m} onClick={() => setDefMode(m)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${defMode === m ? 'bg-[#e6c65a]/15 text-[#e8c35a] border border-[#e6c65a]/40' : 'text-white/50 border border-transparent hover:text-white/80'}`}>
                    {m === 'monster' ? 'Monster' : 'Kit'}
                  </button>
                ))}
              </div>
            </div>
            {defMode === 'monster' ? (
              <>
                <input value={mobQ} onChange={e => setMobQ(e.target.value)} placeholder="Search monsters…"
                  className="w-full px-2.5 py-1.5 mb-2 bg-white/5 border border-white/15 rounded-lg text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#e6c65a]/50" />
                {!monsters ? <Loader size={20} /> : (
                  <div className="max-h-44 overflow-y-auto space-y-0.5 pr-1">
                    {mobGroups.slice(0, 60).map(g => (
                      <div key={g.key}>
                        {g.grades.map(gr => (
                          <button key={gr.id} onClick={() => setMob(gr)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 transition-colors ${mob?.id === gr.id ? 'bg-[#e6c65a]/15 border border-[#e6c65a]/40' : 'bg-white/[0.03] border border-white/10 hover:border-white/30'}`}>
                            {g.iconUrl && <img src={g.iconUrl} alt="" className="w-4 h-4 object-contain" />}
                            <span className="text-white/85 font-semibold flex-1 truncate">{g.name}</span>
                            <span className={`text-[10px] font-bold uppercase ${gr.grade === 'nightmare' ? 'text-red-300' : gr.grade === 'elite' ? 'text-[#8f9cf5]' : 'text-white/45'}`}>{GRADE_LABEL[gr.grade]}</span>
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <KitLoader side="" pickSide="def" sel={defSel} onPick={setDefSel} />
            )}
          </div>
        </div>

        {/* Attacker weapon + zone */}
        {atk && (
          <div className="bb-panel rounded-xl p-4 mb-5">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <span className="text-white/50 text-xs">Weapon:</span>
                {atk.weapons.length === 0 ? (
                  <span className="text-red-300/80 text-xs">This kit has no weapon — add one in the <Link href="/kit-builder" className="underline">builder</Link>.</span>
                ) : (
                  <select value={weaponIdx} onChange={e => { setWeaponIdx(Number(e.target.value)); setDmgRoll(null); }}
                    className="px-2 py-1.5 bg-[#14181f] border border-white/15 rounded-lg text-xs text-white/85">
                    {atk.weapons.map((w, i) => <option key={w.slot} value={i}>{w.name} ({w.dmgMin}–{w.dmgMax})</option>)}
                  </select>
                )}
              </div>
              {weapon && (
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <span className="text-white/50 text-xs shrink-0">Weapon dmg roll:</span>
                  <input type="range" min={weapon.dmgMin} max={Math.max(weapon.dmgMax, weapon.dmgMin + 1)} value={dmg} step={1}
                    onChange={e => setDmgRoll(Number(e.target.value))} className="flex-1 accent-[#e6c65a]" />
                  <span className="text-[#f3dc8a] font-bold text-sm tabular-nums w-8 text-right">{dmg}</span>
                  <span className="text-white/40 text-[10px]">({weapon.dmgMin}–{weapon.dmgMax})</span>
                </div>
              )}
              <div className="flex gap-1">
                {(['body', 'head', 'limb'] as HitZone[]).map(z => (
                  <button key={z} onClick={() => setZone(z)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${zone === z ? 'bg-[#e6c65a]/15 text-[#e8c35a] border border-[#e6c65a]/40' : 'text-white/50 border border-transparent hover:text-white/80'}`}>
                    {ZONE_LABEL[z]}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-[11px] text-white/45">
              <span>HP <span className="text-white/80 font-semibold">{atk.hp}</span></span>
              <span>PDR <span className="text-white/80 font-semibold">{fmtPct(atk.pdr)}</span></span>
              <span>MDR <span className="text-white/80 font-semibold">{fmtPct(atk.mdr)}</span></span>
              <span>Phys bonus <span className="text-white/80 font-semibold">{fmtPct(atk.physBonus)}</span></span>
              {atk.undeadBonus > 0 && <span>vs undead <span className="text-white/80 font-semibold">+{fmtPct(atk.undeadBonus)}</span></span>}
              {atk.demonBonus > 0 && <span>vs demons <span className="text-white/80 font-semibold">+{fmtPct(atk.demonBonus)}</span></span>}
              {atk.armorPen > 0 && <span>Armor pen <span className="text-white/80 font-semibold">{fmtPct(atk.armorPen)}</span></span>}
              <span>Move spd <span className="text-white/80 font-semibold">{Math.round(atk.moveSpeed)}</span></span>
              <span>Action spd <span className="text-white/80 font-semibold">{fmtPct(atk.actionSpeed)}</span></span>
            </div>
          </div>
        )}

        {/* Results */}
        {atk && weapon && result && (
          <div className="bb-panel rounded-xl shadow-2xl p-5 sm:p-7">
            <h2 className="text-xl sm:text-2xl font-bold text-[#e6c65a] mb-1" style={{ fontFamily: serif }}>
              {atk.label} <span className="text-white/40 text-base font-normal">vs</span> {result.targetName}
            </h2>
            <p className="text-white/40 text-xs mb-4">Target PDR {fmtPct(result.targetPdr)}{weapon.projectile && defMode === 'monster' && mob ? ` (+${fmtPct(mob.projDR)} vs projectiles)` : ''}{result.vsUndead ? ' · undead' : ''}{result.vsDemon ? ' · demon' : ''} · your PDR {fmtPct(atk.pdr)}</p>
            <div className="grid sm:grid-cols-2 gap-x-8">
              <div>
                <ResultRow label={`Damage per ${ZONE_LABEL[zone].toLowerCase()} swing`} value={Math.round(result.hit * 10) / 10}
                  sub={`weapon ${dmg} + bonus ${fmtPct(atk.physBonus)}`} />
                <ResultRow label="Swings to kill" value={result.hits} sub={`vs ${defMode === 'monster' && mob ? mob.hp : defKit?.hp} HP`} />
                <ResultRow label="Estimated time" value={`~${result.ttk}s`} sub={`at ${fmtPct(atk.actionSpeed)} action speed — rough`} />
                {result.bp && (
                  <ResultRow label="Next breakpoint" value={`${result.bp} dmg`}
                    sub={`+${result.bp - Math.ceil(dmg)} weapon damage cuts one swing`} />
                )}
              </div>
              <div>
                <ResultRow label={defMode === 'monster' ? 'Incoming damage per hit' : 'Incoming swing (their max)'} value={Math.round(result.incDmg * 10) / 10}
                  sub={`after your ${fmtPct(atk.pdr)} PDR`} />
                <ResultRow label="Hits you survive" value={result.incHits} sub={`of your ${atk.hp} HP`} />
              </div>
            </div>
            <p className="text-white/35 text-[11px] mt-4">
              Weapon combos and per-swing timing vary — treat the estimate as a guide, not gospel. Community-derived curves, not official formulas.
            </p>
          </div>
        )}

        {atk && !weapon && (
          <p className="text-center text-white/50 italic text-sm">This kit has no weapon equipped — pick a kit with a main-hand weapon.</p>
        )}
        {atk && weapon && !result && (
          <p className="text-center text-white/50 italic text-sm">Pick a {defMode === 'monster' ? 'monster' : 'defending kit'} above to run the sim.</p>
        )}
        {!atk && (
          <p className="text-center text-white/40 italic text-sm">Load a kit to start. Your last Kit Builder kit is one click away.</p>
        )}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen p-8 text-center"><Loader size={40} /></div>}>
      <SimPage />
    </Suspense>
  );
}
