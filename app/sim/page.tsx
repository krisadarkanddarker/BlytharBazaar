'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import Header from '../components/Header';
import Loader from '../components/Loader';
import {
  loadKitProfile, loadMonsters, swingDamage, swingBreakdown, hitsToKill, estFightSeconds, hitLocationMult,
  nextBreakpoint, ZONE_MULT, HEADSHOT_CAP, type CombatProfile, type MonsterProfile, type HitZone, type SwingOpts,
} from '../lib/combat';
import { decodeKitPayload } from '../lib/kitPayload';
import { spellHit } from '../lib/spells';
import { SIM_PICK_KEY, SIM_STATE_KEY, type SimSide } from '../lib/simPick';
import { FaceOff, HealthBar, DamagePop, BodyDiagram, gradeText } from './visuals';

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";
const GRADES = ['common', 'elite', 'nightmare'] as const;
const GRADE_LABEL: Record<string, string> = { common: 'Common', elite: 'Elite', nightmare: 'Nightmare' };
const ZONES: HitZone[] = ['head', 'body', 'arms', 'hands', 'legs', 'feet'];
const ZONE_LABEL: Record<HitZone, string> = { head: 'Head', body: 'Body', arms: 'Arms', hands: 'Hands', legs: 'Legs', feet: 'Feet' };
const WIKI_DAMAGE = 'https://darkanddarker.wiki.spellsandguns.com/Damage';
const WIKI_WEAPONS = 'https://darkanddarker.wiki.spellsandguns.com/Weapons';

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
      if (!enc) { setErr('NO_BUILDER_KIT'); return; }
      apply(enc, 'My builder kit', 'builder');
    } catch { setErr('NO_BUILDER_KIT'); }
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
      {err && <p className="text-red-300/80 text-xs mt-1">{err === 'NO_BUILDER_KIT' ? <>No saved builder kit found. <Link href="/kit-builder" className="underline hover:text-red-200">Build one in the Kit Builder</Link> first.</> : err}</p>}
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
  const [combo, setCombo] = useState(1);
  const [copied, setCopied] = useState(false);
  const [tick, setTick] = useState(0);
  const [spellIdx, setSpellIdx] = useState(0);
  const [partsOff, setPartsOff] = useState<number[] | null>(null); // null = default parts
  const [projOverride, setProjOverride] = useState<boolean | null>(null); // null = from the spell's wording
  const [spellHead, setSpellHead] = useState(false);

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
    if (!k && !d) {
      // No kit in the link: pick up where this tab left off. A linked monster
      // (Compendium's Simulate fight) keeps the kit and replaces only the target.
      try {
        const st = JSON.parse(sessionStorage.getItem(SIM_STATE_KEY) || 'null');
        if (st?.atk?.encoded) setAtkSel(st.atk);
        if (st?.def?.encoded) setDefSel(st.def);
        if (m) mode = 'monster';
        else {
          if (st?.defMode === 'kit' || st?.defMode === 'monster') mode = st.defMode;
          if (typeof st?.mob === 'string') m = st.mob;
        }
      } catch { /* ignore */ }
    }
    const linkedMob = params.get('mob');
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
        if (found) {
          setMob(found);
          if (!mode) setDefMode('monster');
          // Show the linked monster in the list, which only lists the first matches.
          if (linkedMob) setMobQ(found.name);
        }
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
    setWeaponIdx(0); setDmgRoll(null); setSpellIdx(0); setPartsOff(null); setProjOverride(null);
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
    const opts: SwingOpts = {
      zone, vsUndead, vsDemon, combo,
      projRed: weapon.projectile ? (isMob ? (target as MonsterProfile).projDR : (target as CombatProfile).projDR) : 0,
      headshotDR: isMob ? 0 : (target as CombatProfile).headshotDR,
    };

    const br = swingBreakdown(atk, dmg, targetPdr, opts);
    const hit = br.total;
    const hits = hitsToKill(targetHp, hit);
    const ttk = estFightSeconds(hits, atk.actionSpeed);
    const bp = nextBreakpoint(atk, Math.ceil(dmg), targetHp, targetPdr, opts, weapon.dmgMax);
    // Same hit vs body and head, for a quick side-by-side.
    const bodyHits = hitsToKill(targetHp, swingDamage(atk, dmg, targetPdr, { ...opts, zone: 'body' }));
    const headHits = hitsToKill(targetHp, swingDamage(atk, dmg, targetPdr, { ...opts, zone: 'head' }));

    // Every grade of the picked monster, so Common/Elite/Nightmare compare at a glance.
    const gradeRows = isMob ? GRADES.map(gr => (monsters || []).find(x => x.archetype && x.archetype === (target as MonsterProfile).archetype && x.grade === gr))
      .filter(Boolean).map(m => {
        const mm = m as MonsterProfile;
        const o = { ...opts, projRed: weapon.projectile ? mm.projDR : 0 };
        return { id: mm.id, grade: mm.grade, hp: mm.hp, icon: mm.iconUrl, hits: hitsToKill(mm.hp, swingDamage(atk, dmg, mm.physDR, o)) };
      }) : [];

    // Incoming damage
    const defW = !isMob ? (target as CombatProfile).weapons[0] : undefined;
    const incDmg = isMob
      ? (target as MonsterProfile).physDmg * (1 - atk.pdr / 100)
      : swingDamage(target as CombatProfile, defW?.dmgMax ?? 0, atk.pdr, { zone: 'body', projRed: defW?.projectile ? atk.projDR : 0 });
    const incHits = hitsToKill(atk.hp, incDmg);

    return { hit, br, hits, ttk, bp, bodyHits, headHits, gradeRows, targetName, targetPdr, targetHp, incDmg, incHits, vsUndead, vsDemon, defW };
  }, [atk, weapon, dmg, zone, combo, defMode, mob, defKit, monsters]);

  // Spells: per-cast magical damage against the same target.
  const spell = atk?.spells[Math.min(spellIdx, Math.max(0, (atk?.spells.length ?? 1) - 1))] || null;
  // By default count the first direct hit, or the first part if the spell only deals damage over time.
  const defaultParts = (n: { duration?: number }[]) => { const i = n.findIndex(p => !p.duration); return [i >= 0 ? i : 0]; };
  const partsOn = spell ? (partsOff ?? defaultParts(spell.parts)) : [];
  const spellProj = spell ? (projOverride ?? spell.projectile) : false;
  // A projectile's headshot applies to its direct hit only (the first part without a duration).
  const headPart = spell ? spell.parts.findIndex(p => !p.duration) : -1;
  const spellResult = useMemo(() => {
    if (!atk || !spell || !spell.parts.length) return null;
    const target = defMode === 'monster' ? mob : defKit;
    if (!target) return null;
    const isMob = defMode === 'monster';
    const targetHp = isMob ? (target as MonsterProfile).hp : (target as CombatProfile).hp;
    const targetMdr = isMob ? (target as MonsterProfile).magDR : (target as CombatProfile).mdr;
    const o = { vsUndead: isMob && (target as MonsterProfile).isUndead, vsDemon: isMob && (target as MonsterProfile).isDemon };
    const headMult = spellProj && spellHead ? hitLocationMult(atk, 'head', isMob ? 0 : (target as CombatProfile).headshotDR) : 1;
    const rows = spell.parts.map((p, i) => ({ part: p, hit: spellHit(atk, p, targetMdr, { ...o, locMult: i === headPart ? headMult : 1 }) }));
    const perCast = rows.reduce((n, r, i) => n + (partsOn.includes(i) ? r.hit.total : 0), 0);
    return { rows, perCast, casts: hitsToKill(targetHp, perCast), targetHp, targetMdr };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atk, spell, partsOn.join(','), spellProj, spellHead, headPart, defMode, mob, defKit]);

  const canSwap = defMode === 'kit' && !!atkSel && !!defSel;
  const swap = () => { const a2 = atkSel; setAtkSel(defSel); setDefSel(a2); };

  const copyLink = async () => {
    const u = new URL(window.location.origin + '/sim');
    if (atkSel) u.searchParams.set('kit', atkSel.encoded);
    if (defMode === 'kit' && defSel) u.searchParams.set('defkit', defSel.encoded);
    if (defMode === 'monster' && mob) u.searchParams.set('mob', mob.id);
    try { await navigator.clipboard.writeText(u.toString()); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };

  const fmtPct = (v: number) => `${Math.round(v * 10) / 10}%`;
  const zoneMult = (z: HitZone) => (z === 'head' && atk ? Math.min(HEADSHOT_CAP, ZONE_MULT.head + atk.headshotBonus / 100) : ZONE_MULT[z]);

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

        {(canSwap || atkSel) && (
          <div className="flex flex-wrap justify-center gap-2 mb-4">
            {canSwap && (
              <button onClick={swap} className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-white/75 text-xs font-bold hover:bg-white/10 transition-colors">Swap sides</button>
            )}
            {atkSel && (
              <button onClick={copyLink} className="px-3 py-1.5 rounded-lg border border-[#e6c65a]/30 bg-[#e6c65a]/[0.06] text-[#f3dc8a] text-xs font-bold hover:bg-[#e6c65a]/15 transition-colors">{copied ? 'Link copied' : 'Copy link to this matchup'}</button>
            )}
          </div>
        )}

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
                  <div className="max-h-56 overflow-y-auto space-y-0.5 pr-1">
                    {mobGroups.slice(0, 60).map(g => (
                      <div key={g.key}>
                        {g.grades.map(gr => (
                          <button key={gr.id} onClick={() => setMob(gr)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 transition-colors ${mob?.id === gr.id ? 'bg-[#e6c65a]/15 border border-[#e6c65a]/40' : 'bg-white/[0.03] border border-white/10 hover:border-white/30'}`}>
                            {(gr.iconUrl || g.iconUrl) ? <img src={gr.iconUrl || g.iconUrl} alt="" loading="lazy" className="w-7 h-7 object-contain shrink-0" /> : <span className="w-7 h-7 shrink-0" />}
                            <span className="text-white/85 font-semibold flex-1 truncate">{g.name}</span>
                            <span className={`text-[10px] font-bold uppercase ${gradeText(gr.grade)}`}>{GRADE_LABEL[gr.grade]}</span>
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

        {(atk || (defMode === 'monster' ? mob : defKit)) && (
          <FaceOff atk={atk} mob={defMode === 'monster' ? mob : null} defKit={defMode === 'kit' ? defKit : null} tick={tick} />
        )}

        {/* Attacker weapon + zone */}
        {atk && (
          <div className="bb-panel rounded-xl p-4 mb-5">
            <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
            <div className="flex-1 min-w-0 flex flex-col items-stretch gap-3">
              <div className="flex items-center gap-2 min-w-0">
                {weapon?.icon && <img src={weapon.icon} alt="" className="w-9 h-9 object-contain shrink-0 icon-halo" />}
                <span className="text-white/50 text-xs shrink-0">Weapon:</span>
                {atk.weapons.length === 0 ? (
                  <span className="text-red-300/80 text-xs">This kit has no weapon — add one in the <Link href="/kit-builder" className="underline">builder</Link>.</span>
                ) : (
                  <select value={weaponIdx} onChange={e => { setWeaponIdx(Number(e.target.value)); setDmgRoll(null); }}
                    className="flex-1 lg:flex-none min-w-0 px-2 py-1.5 bg-[#14181f] border border-white/15 rounded-lg text-xs text-white/85">
                    {atk.weapons.map((w, i) => <option key={w.slot} value={i}>{w.name} ({w.dmgMin}–{w.dmgMax})</option>)}
                  </select>
                )}
              </div>
              {weapon && (
                <div className="flex items-center gap-2 min-w-0 lg:flex-1 lg:min-w-[220px]">
                  <span className="text-white/50 text-xs shrink-0">Weapon dmg roll:</span>
                  <input type="range" min={weapon.dmgMin} max={Math.max(weapon.dmgMax, weapon.dmgMin + 1)} value={dmg} step={1}
                    onChange={e => setDmgRoll(Number(e.target.value))} className="flex-1 min-w-0 accent-[#e6c65a]" />
                  <span className="text-[#f3dc8a] font-bold text-sm tabular-nums w-8 text-right">{dmg}</span>
                  <span className="text-white/40 text-[10px] shrink-0 whitespace-nowrap">({weapon.dmgMin}–{weapon.dmgMax})</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <label htmlFor="sim-combo" className="text-white/50 text-xs shrink-0" title="Per-weapon combo multiplier from the wiki's Weapons page. 1 = first swing.">Combo ×</label>
                <input id="sim-combo" type="number" min={0.1} max={3} step={0.05} value={combo}
                  onChange={e => { const v = Number(e.target.value); setCombo(isFinite(v) && v > 0 ? v : 1); }}
                  className="w-16 px-2 py-1 bg-white/5 border border-white/15 rounded-lg text-xs text-white tabular-nums focus:outline-none focus:border-[#e6c65a]/50" />
                <a href={WIKI_WEAPONS} target="_blank" rel="noopener noreferrer" className="text-[10px] text-white/40 underline hover:text-white/70">weapon combos</a>
              </div>
            </div>
            <div className="flex justify-center sm:justify-end shrink-0">
              <BodyDiagram zone={zone} onPick={setZone} label={ZONE_LABEL} mult={zoneMult} />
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
            <div className="grid sm:grid-cols-[auto_1fr] gap-4 sm:gap-6 items-center mb-4 rounded-lg border border-white/10 bg-black/20 p-3 sm:p-4">
              <div className="text-center sm:text-left sm:min-w-[130px]">
                <p className="text-white/55 text-[11px] uppercase tracking-wider">Per {ZONE_LABEL[zone].toLowerCase()} hit</p>
                <p className="text-4xl sm:text-5xl font-bold leading-tight"><DamagePop value={Math.round(result.hit * 10) / 10} head={zone === 'head'} /></p>
                <p className="text-white/40 text-[10px]">weapon roll {dmg}{combo !== 1 ? ` × combo ${combo}` : ''}</p>
              </div>
              <HealthBar hp={result.targetHp} hit={result.hit} hits={result.hits} onTick={() => setTick(t => t + 1)} />
            </div>
            <div className="grid sm:grid-cols-2 gap-x-8">
              <div>
                <ResultRow label="Hits to kill" value={result.hits} sub={`vs ${result.targetHp} HP`} />
                <ResultRow label="Body / head hits to kill" value={`${result.bodyHits} / ${result.headHits}`} />
                <ResultRow label="Estimated time" value={`~${result.ttk}s`} sub={`at ${fmtPct(atk.actionSpeed)} action speed, rough`} />
                {result.bp && (
                  <ResultRow label="Next breakpoint" value={`${result.bp} dmg`}
                    sub={`+${result.bp - Math.ceil(dmg)} weapon damage cuts one hit`} />
                )}
              </div>
              <div>
                <ResultRow label={defMode === 'monster' ? 'Incoming damage per hit' : `Incoming hit (${result.defW?.name || 'their weapon'}, max roll)`} value={Math.round(result.incDmg * 10) / 10}
                  sub={`after your ${fmtPct(atk.pdr)} PDR`} />
                <ResultRow label="Hits you survive" value={result.incHits} sub={`of your ${atk.hp} HP`} />
                {result.gradeRows.length > 1 && (
                  <div className="mt-3">
                    <p className="text-white/45 text-[11px] uppercase tracking-wider mb-1">Every grade, {ZONE_LABEL[zone].toLowerCase()} hits</p>
                    <div className="grid grid-cols-3 gap-2">
                      {result.gradeRows.map(g => (
                        <button key={g.id} onClick={() => { const m = monsters?.find(x => x.id === g.id); if (m) setMob(m); }}
                          className={`sim-grade sim-grade-${g.grade} rounded-lg px-2 py-2 text-center border transition-colors ${mob?.id === g.id ? 'border-[#e6c65a]/60 bg-[#e6c65a]/10' : 'border-transparent bg-white/[0.03] hover:bg-white/[0.06]'}`}>
                          {g.icon ? <img src={g.icon} alt="" loading="lazy" className="mx-auto w-10 h-10 object-contain" /> : null}
                          <span className={`block text-[10px] font-bold uppercase ${gradeText(g.grade)}`}>{GRADE_LABEL[g.grade] || g.grade}</span>
                          <span className="block text-[#f3ecd0] font-bold text-sm tabular-nums">{g.hits}</span>
                          <span className="block text-white/35 text-[10px] tabular-nums">{g.hp} HP</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <details className="mt-4 rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
              <summary className="cursor-pointer text-xs font-bold text-[#e6c65a]">How this hit was worked out</summary>
              <div className="mt-2 text-[11px] text-white/60 space-y-1 tabular-nums">
                <p>Weapon {dmg}{combo !== 1 ? ` × combo ${combo}` : ''}{atk.addWeapon ? ` + gear weapon damage ${atk.addWeapon}` : ''} = <span className="text-white/85">{Math.round(result.br.core * 10) / 10}</span></p>
                <p>× (1 + power bonus {fmtPct(atk.physBonus)}){atk.addPhys ? ` + additional physical ${atk.addPhys}` : ''} = <span className="text-white/85">{Math.round(result.br.powered * 10) / 10}</span></p>
                <p>× hit location {Math.round(result.br.zoneMult * 100) / 100}{result.br.raceMult !== 1 ? ` × race bonus ${Math.round(result.br.raceMult * 100) / 100}` : ''}</p>
                <p>× (1 − target DR {fmtPct(result.br.drAfterPen)}{atk.armorPen ? ` after ${fmtPct(atk.armorPen)} armor pen` : ''}){result.br.projMult !== 1 ? ` × (1 − projectile reduction ${fmtPct((1 - result.br.projMult) * 100)})` : ''}</p>
                {result.br.trueDmg ? <p>+ true physical {result.br.trueDmg}</p> : null}
                <p>= <span className="text-[#f3dc8a] font-bold">{Math.round(result.hit * 10) / 10}</span> per hit</p>
              </div>
            </details>

            <p className="text-white/35 text-[11px] mt-4">
              Physical weapon hits, using the <a href={WIKI_DAMAGE} target="_blank" rel="noopener noreferrer" className="underline hover:text-white/60">wiki damage formula</a>. Combo and impact-zone multipliers differ per weapon, so set the combo yourself. Spells are worked out in their own section below. Buffs and projectile falloff aren&apos;t included, and monster attacks are their listed base damage.
            </p>
          </div>
        )}

        {atk && atk.spells.length > 0 && (
          <div className="bb-panel rounded-xl shadow-2xl p-5 sm:p-7 mt-5">
            <h2 className="text-xl sm:text-2xl font-bold text-[#e6c65a] mb-1" style={{ fontFamily: serif }}>Spells</h2>
            <p className="text-white/40 text-xs mb-3">The spells on this kit&apos;s wheels{atk.spells.some(x => x.mergedFrom) ? ', plus the merged spells they unlock' : ''}. Pick one to see its damage per cast.</p>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {atk.spells.map((sp, i) => (
                <button key={`${sp.id}-${i}`} onClick={() => { setSpellIdx(i); setPartsOff(null); setProjOverride(null); }}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs font-bold transition-colors ${spell?.id === sp.id ? 'bg-[#e6c65a]/15 border-[#e6c65a]/50 text-[#f3dc8a]' : 'bg-white/[0.03] border-white/10 text-white/70 hover:border-white/30'}`}>
                  {sp.icon && <img src={sp.icon} alt="" className="w-6 h-6 object-contain" />}
                  {sp.name}
                  {sp.mergedFrom && <span className="text-[9px] uppercase tracking-wider text-[#bea8f2]">merged</span>}
                </button>
              ))}
            </div>
            {spell && (
              <>
                <p className="text-white/50 text-[11px] mb-2">
                  {[spell.school && spell.school[0].toUpperCase() + spell.school.slice(1), spell.tier != null && `Tier ${spell.tier}`, spell.wheel && `Wheel ${spell.wheel === 1 ? 'I' : 'II'}`, spell.mergedFrom && `Merged from ${spell.mergedFrom.join(' + ')}`, spell.castTime != null && `${spell.castTime}s cast`, spell.cooldown != null && `${spell.cooldown}s cooldown`].filter(Boolean).join(' · ')}
                </p>
                {spell.description && <p className="text-white/45 text-[11px] italic mb-3 whitespace-pre-line">{spell.description}</p>}
                {spell.parts.length === 0 ? (
                  <p className="text-white/50 text-sm italic">DarkerDB lists no magical damage for {spell.name}, so there&apos;s nothing to simulate.</p>
                ) : !spellResult ? (
                  <p className="text-white/50 text-sm italic">Pick a {defMode === 'monster' ? 'monster' : 'defending kit'} above to see spell damage.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5 mb-2">
                      <button onClick={() => setProjOverride(!spellProj)} aria-pressed={spellProj}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${spellProj ? 'bg-[#bea8f2]/15 border-[#bea8f2]/50 text-[#bea8f2]' : 'bg-white/[0.03] border-white/10 text-white/50 hover:border-white/30'}`}>
                        {spellProj ? '✓ ' : ''}Projectile
                      </button>
                      {spellProj && headPart >= 0 && (
                        <button onClick={() => setSpellHead(h => !h)} aria-pressed={spellHead}
                          className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${spellHead ? 'bg-red-500/15 border-red-400/50 text-red-300' : 'bg-white/[0.03] border-white/10 text-white/50 hover:border-white/30'}`}>
                          {spellHead ? '✓ ' : ''}Headshot (×{Math.round(hitLocationMult(atk, 'head', defMode === 'kit' && defKit ? defKit.headshotDR : 0) * 100) / 100})
                        </button>
                      )}
                      <span className="text-white/35 text-[10px]">{projOverride == null ? 'projectile or not is read from the spell’s wording; tap to change' : 'set by you'}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {spellResult.rows.map((r, i) => {
                        const on = partsOn.includes(i);
                        return (
                          <button key={i} onClick={() => setPartsOff(on ? partsOn.filter(x => x !== i) : [...partsOn, i])} aria-pressed={on}
                            className={`px-2 py-1 rounded-lg border text-[11px] font-bold tabular-nums transition-colors ${on ? 'bg-[#e6c65a]/15 border-[#e6c65a]/50 text-[#f3dc8a]' : 'bg-white/[0.03] border-white/10 text-white/50 hover:border-white/30'}`}>
                            {on ? '✓ ' : ''}{r.part.label}: {r.part.base}{r.part.duration ? ` over ${r.part.duration}s` : ''} ({Math.round(r.part.ratio * 100)}%) → {Math.round(r.hit.total * 10) / 10}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid sm:grid-cols-[auto_1fr] gap-4 sm:gap-6 items-center rounded-lg border border-white/10 bg-black/20 p-3 sm:p-4">
                      <div className="text-center sm:text-left sm:min-w-[130px]">
                        <p className="text-white/55 text-[11px] uppercase tracking-wider">Per cast</p>
                        <p className="text-4xl sm:text-5xl font-bold leading-tight text-[#f3dc8a] tabular-nums">{Math.round(spellResult.perCast * 10) / 10}</p>
                        <p className="text-white/40 text-[10px]">parts ticked above</p>
                      </div>
                      <div>
                        <ResultRow label="Casts to kill" value={spellResult.perCast > 0 ? spellResult.casts : '—'} sub={`vs ${spellResult.targetHp} HP`} />
                        <ResultRow label="Target magical DR" value={fmtPct(spellResult.targetMdr)} sub={atk.magicPen ? `your ${fmtPct(atk.magicPen)} magic penetration lowers it` : undefined} />
                      </div>
                    </div>
                    <details className="mt-4 rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
                      <summary className="cursor-pointer text-xs font-bold text-[#e6c65a]">How each part was worked out</summary>
                      <div className="mt-2 text-[11px] text-white/60 space-y-2 tabular-nums">
                        {spellResult.rows.map((r, i) => (
                          <div key={i}>
                            <p className="text-white/80 font-semibold">{r.part.label}</p>
                            <p>Base {r.part.base}{atk.gearMagic ? ` + gear magical damage ${atk.gearMagic}` : ''} = {Math.round(r.hit.core * 10) / 10}</p>
                            <p>× (1 + magic power bonus {fmtPct(atk.magicBonus)} × scaling {Math.round(r.part.ratio * 100)}%){atk.addMagic ? ` + additional magical ${atk.addMagic} × scaling` : ''} = {Math.round(r.hit.powered * 10) / 10}</p>
                            <p>{r.hit.locMult !== 1 ? `× headshot ${Math.round(r.hit.locMult * 100) / 100} ` : ''}{r.hit.raceMult !== 1 ? `× race bonus ${Math.round(r.hit.raceMult * 100) / 100} ` : ''}× (1 − target magical DR {fmtPct(r.hit.drAfterPen)}){r.hit.trueDmg ? ` + true magical ${Math.round(r.hit.trueDmg * 10) / 10}` : ''} = <span className="text-[#f3dc8a] font-bold">{Math.round(r.hit.total * 10) / 10}</span></p>
                          </div>
                        ))}
                      </div>
                    </details>
                  </>
                )}
                <p className="text-white/35 text-[11px] mt-4">
                  Spell numbers come from DarkerDB and the order of steps from the <a href={WIKI_DAMAGE} target="_blank" rel="noopener noreferrer" className="underline hover:text-white/60">wiki damage formula</a>. A projectile spell&apos;s headshot bonus applies to its direct hit only, not to splash or damage over time, and over-time parts are shown as their listed total. Whether a spell&apos;s parts stack on one target varies, so tick the parts you expect to land.
                </p>
              </>
            )}
          </div>
        )}

        {atk && !weapon && (
          <p className="text-center text-white/50 italic text-sm mt-4">This kit has no weapon equipped, so weapon hits can&apos;t be worked out{atk.spells.length ? '. Spells are above.' : '. Pick a kit with a main-hand weapon.'}</p>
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
