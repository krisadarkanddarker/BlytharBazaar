'use client';
// Visual pieces for the Combat Sim: face-off stages (3D character and monster
// models, or portraits), a draining health bar, a counting damage number and a
// clickable body diagram. The math stays in lib/combat.ts; these only draw it.
import React, { createElement, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { CombatProfile, MonsterProfile, HitZone } from '../lib/combat';

const CharacterViewer = dynamic(() => import('../components/CharacterViewer'), { ssr: false });

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";
const GRADE_LABEL: Record<string, string> = { common: 'Common', elite: 'Elite', nightmare: 'Nightmare' };
export const gradeText = (g: string) => (g === 'nightmare' ? 'text-red-300' : g === 'elite' ? 'text-[#8f9cf5]' : 'text-white/45');

// Same loader and script id as the Compendium, so the script is added once.
function ensureModelViewer() {
  if (typeof document === 'undefined' || document.getElementById('model-viewer-script')) return;
  const sc = document.createElement('script');
  sc.id = 'model-viewer-script';
  sc.type = 'module';
  sc.src = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js';
  document.head.appendChild(sc);
}

function useMedia(query: string) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const f = () => setOn(mq.matches);
    f(); mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [query]);
  return on;
}
export const useReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)');

// ---------- damage number ----------

export function DamagePop({ value, head }: { value: number; head?: boolean }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (reduced) { setShown(value); return; }
    let raf = 0; const t0 = performance.now(); const dur = 450;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      setShown(value * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced]);
  return (
    <span key={`${value}-${head ? 'h' : 'b'}`} className={`sim-pop tabular-nums ${head ? 'sim-pop-head' : 'text-[#f3dc8a]'}`}
      style={{ fontFamily: serif }}>
      {Math.round(shown * 10) / 10}
    </span>
  );
}

// ---------- health bar ----------

const MAX_NOTCHES = 40;

export function HealthBar({ hp, hit, hits, onTick }: { hp: number; hit: number; hits: number; onTick?: () => void }) {
  const reduced = useReducedMotion();
  const [gone, setGone] = useState(0);
  const [run, setRun] = useState(0);
  const tickRef = useRef(onTick);
  tickRef.current = onTick;

  useEffect(() => {
    if (!isFinite(hits) || hits <= 0) { setGone(0); return; }
    if (reduced) { setGone(hits); return; }
    setGone(0);
    const every = Math.max(60, Math.min(220, 1800 / hits));
    let n = 0;
    const id = setInterval(() => {
      n += 1; setGone(n); tickRef.current?.();
      if (n >= hits) clearInterval(id);
    }, every);
    return () => clearInterval(id);
  }, [hp, hit, hits, reduced, run]);

  const ok = isFinite(hits) && hits > 0 && hp > 0;
  const left = ok ? Math.max(0, Math.round((hp - gone * hit) * 10) / 10) : hp;
  const notched = ok && hits <= MAX_NOTCHES;
  const frac = hp > 0 ? left / hp : 0;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <span className="text-white/55 text-[11px] uppercase tracking-wider">Target health</span>
        <span className="text-[11px] tabular-nums text-white/60">
          <span className="text-[#f3ecd0] font-bold">{left}</span> / {hp} HP
          {ok && <span className="ml-2 text-white/40">hit {Math.min(gone, hits)} of {hits}</span>}
        </span>
      </div>
      <div className="relative h-5 rounded-md border border-white/15 bg-black/50 overflow-hidden flex" role="img"
        aria-label={ok ? `${hits} hits to empty ${hp} HP` : `${hp} HP`}>
        {notched ? Array.from({ length: hits }, (_, j) => {
          // Leftmost notch is the killing blow (it may be partial); hits drain from the right.
          const w = j === 0 ? hp - (hits - 1) * hit : hit;
          const down = j >= hits - gone;
          return (
            <span key={j} className="sim-notch h-full border-r border-black/70 last:border-r-0"
              style={{ width: `${(Math.max(0, w) / hp) * 100}%`, background: down ? 'rgba(255,255,255,0.04)' : 'linear-gradient(180deg,#ef4444,#991b1b)', opacity: down ? 0.5 : 1 }} />
          );
        }) : (
          <span className="sim-notch h-full" style={{ width: `${frac * 100}%`, background: 'linear-gradient(180deg,#ef4444,#991b1b)' }} />
        )}
      </div>
      {ok && !reduced && (
        <button onClick={() => setRun(r => r + 1)} className="mt-1.5 text-[10px] text-white/40 underline hover:text-white/70">Replay</button>
      )}
    </div>
  );
}

// ---------- body diagram ----------

const PARTS: { zone: HitZone; shapes: React.ReactNode }[] = [
  { zone: 'head', shapes: <circle cx="50" cy="18" r="13" /> },
  { zone: 'body', shapes: <rect x="34" y="34" width="32" height="58" rx="6" /> },
  { zone: 'arms', shapes: <><rect x="20" y="36" width="12" height="46" rx="5" /><rect x="68" y="36" width="12" height="46" rx="5" /></> },
  { zone: 'hands', shapes: <><circle cx="26" cy="90" r="6" /><circle cx="74" cy="90" r="6" /></> },
  { zone: 'legs', shapes: <><rect x="36" y="94" width="12" height="76" rx="5" /><rect x="52" y="94" width="12" height="76" rx="5" /></> },
  { zone: 'feet', shapes: <><rect x="32" y="172" width="17" height="10" rx="4" /><rect x="51" y="172" width="17" height="10" rx="4" /></> },
];

export function BodyDiagram({ zone, onPick, label, mult }: {
  zone: HitZone; onPick: (z: HitZone) => void; label: Record<HitZone, string>; mult: (z: HitZone) => number;
}) {
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 100 186" className="w-[84px] h-[156px] shrink-0" aria-label="Hit location">
        {PARTS.map(p => (
          <g key={p.zone} role="button" tabIndex={0} aria-label={`${label[p.zone]}, ${mult(p.zone)}×`} aria-pressed={zone === p.zone}
            className={`sim-zone ${zone === p.zone ? 'sim-zone-on' : ''}`}
            onClick={() => onPick(p.zone)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(p.zone); } }}>
            <title>{`${label[p.zone]} ${mult(p.zone)}×`}</title>
            {p.shapes}
          </g>
        ))}
      </svg>
      <div className="grid grid-cols-1 gap-0.5 min-w-[92px]">
        {PARTS.map(p => (
          <button key={p.zone} onClick={() => onPick(p.zone)}
            className={`flex justify-between gap-2 px-2 py-0.5 rounded text-[11px] font-bold transition-colors ${zone === p.zone ? 'bg-[#e6c65a]/15 text-[#e8c35a]' : 'text-white/50 hover:text-white/80'}`}>
            <span>{label[p.zone]}</span><span className="opacity-60 font-normal tabular-nums">{mult(p.zone)}×</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- face-off ----------

function Stage({ children, shake, tick }: { children: React.ReactNode; shake?: boolean; tick?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shake || !tick || !ref.current) return;
    const el = ref.current;
    el.classList.remove('sim-hit');
    void el.offsetWidth; // restart the animation
    el.classList.add('sim-hit');
  }, [tick, shake]);
  return (
    <div ref={ref} className="relative h-[150px] sm:h-[240px] rounded-lg border border-[#e6c65a]/15 bg-gradient-to-b from-[#0c1710] to-[#07110c] overflow-hidden flex items-center justify-center">
      {children}
    </div>
  );
}

function KitFigure({ kit, use3d, height }: { kit: CombatProfile; use3d: boolean; height: number }) {
  const [failed, setFailed] = useState(false);
  if (use3d && kit.classId && !failed) {
    return <CharacterViewer classKey={kit.classId} skinId={kit.skinId || ''} gear={kit.gear} height={height} onFail={() => setFailed(true)} />;
  }
  return kit.classIcon
    ? <img src={kit.classIcon} alt="" className="w-16 h-16 sm:w-24 sm:h-24 object-contain opacity-90" />
    : <span className="text-white/15 text-5xl" style={{ fontFamily: serif }}>?</span>;
}

function MonsterFigure({ mob, use3d }: { mob: MonsterProfile; use3d: boolean }) {
  useEffect(() => { if (use3d && mob.modelUrl) ensureModelViewer(); }, [use3d, mob.modelUrl]);
  if (use3d && mob.modelUrl) {
    return createElement('model-viewer', {
      key: mob.modelUrl,
      src: mob.modelUrl,
      poster: mob.iconUrl || undefined,
      alt: `${mob.name} 3D model`,
      autoplay: '',
      'camera-controls': '',
      'auto-rotate': '',
      'shadow-intensity': '1',
      'interaction-prompt': 'none',
      style: { width: '100%', height: '100%', background: 'transparent', '--poster-color': 'transparent' } as React.CSSProperties,
    });
  }
  return mob.iconUrl
    ? <img src={mob.iconUrl} alt="" className="w-24 h-24 sm:w-40 sm:h-40 object-contain" />
    : <span className="text-white/15 text-5xl" style={{ fontFamily: serif }}>?</span>;
}

const SIM_3D_KEY = 'bb_sim_3d';

export function FaceOff({ atk, mob, defKit, tick }: { atk: CombatProfile | null; mob: MonsterProfile | null; defKit: CombatProfile | null; tick: number }) {
  const wide = useMedia('(min-width: 640px)');
  const [pref, setPref] = useState<boolean | null>(null);
  useEffect(() => {
    try { const v = localStorage.getItem(SIM_3D_KEY); if (v === '1' || v === '0') setPref(v === '1'); } catch { /* ignore */ }
  }, []);
  // 3D is on by default on wider screens; phones start with portraits to save data.
  const use3d = pref ?? wide;
  const toggle = () => { const v = !use3d; setPref(v); try { localStorage.setItem(SIM_3D_KEY, v ? '1' : '0'); } catch { /* ignore */ } };
  const h = wide ? 240 : 150;

  const name = (t: string, sub?: React.ReactNode) => (
    <div className="mt-1.5 text-center min-w-0">
      <p className="text-[#f3ecd0] text-xs sm:text-sm font-bold truncate" style={{ fontFamily: serif }}>{t}</p>
      {sub}
    </div>
  );

  return (
    <div className="bb-panel rounded-xl p-3 sm:p-4 mb-5">
      <div className="flex justify-end mb-2">
        <button onClick={toggle} aria-pressed={use3d}
          className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors ${use3d ? 'bg-[#e6c65a]/15 text-[#e8c35a] border-[#e6c65a]/40' : 'text-white/55 border-white/15 hover:text-white/80'}`}>
          {use3d ? '3D on' : 'Show 3D'}
        </button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
        <div className="min-w-0">
          <Stage>{atk ? <KitFigure kit={atk} use3d={use3d} height={h} /> : <span className="text-white/30 text-xs px-3 text-center">Load your kit</span>}</Stage>
          {name(atk?.label || 'Your build')}
        </div>
        <span className="sim-vs text-[#e6c65a] text-2xl sm:text-4xl font-bold select-none" style={{ fontFamily: serif }}>VS</span>
        <div className="min-w-0">
          <Stage shake tick={tick}>
            {mob ? <MonsterFigure mob={mob} use3d={use3d} />
              : defKit ? <KitFigure kit={defKit} use3d={use3d} height={h} />
                : <span className="text-white/30 text-xs px-3 text-center">Pick a target</span>}
          </Stage>
          {mob ? name(mob.name, <p className={`text-[10px] font-bold uppercase ${gradeText(mob.grade)}`}>{GRADE_LABEL[mob.grade] || mob.grade}</p>)
            : name(defKit?.label || 'Target')}
        </div>
      </div>
      {use3d && <p className="mt-2 text-center text-white/30 text-[10px]">Drag a model to turn it.</p>}
    </div>
  );
}
