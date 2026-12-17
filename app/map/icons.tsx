// Small map symbols, one per layer. Drawn here from simple shapes (no game art),
// white on the layer's colour so they stay readable on any room image.
import { CATEGORIES, Category } from '../lib/mapData';

const W = { fill: 'none', stroke: '#fff', strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const F = { fill: '#fff' };

const GLYPHS: Record<Category, React.ReactNode> = {
  // portal ring with a centre point
  exits: <><ellipse cx="12" cy="12" rx="5" ry="7.5" {...W} /><circle cx="12" cy="12" r="1.8" {...F} /></>,
  // standing stone with a glow line
  shrines: <><path d="M9 20V8l3-4 3 4v12z" {...W} /><path d="M7 20h10" {...W} /></>,
  // star for ornate chests and hoards
  special: <path d="M12 3.5l2.5 5.3 5.8.7-4.3 4 1.1 5.7L12 16.4 6.9 19.2 8 13.5l-4.3-4 5.8-.7z" {...F} />,
  // chest: lid line and lock
  chests: <><rect x="4.5" y="7" width="15" height="11" rx="1.5" {...W} /><path d="M4.5 11h15" {...W} /><path d="M12 11v3" {...W} /></>,
  // crown
  bosses: <path d="M4 18l1.5-10 4.5 4.5L12 6l2 6.5L18.5 8 20 18z" {...F} />,
  // skull
  monsters: <><path d="M6 11a6 6 0 0 1 12 0v3.5l-2 1V19H8v-3.5l-2-1z" {...F} /><circle cx="9.6" cy="11.6" r="1.5" fill="#000" /><circle cx="14.4" cy="11.6" r="1.5" fill="#000" /></>,
  // gem
  ores: <><path d="M12 3.5l7 6.5-7 10.5L5 10z" {...F} /><path d="M5 10h14" stroke="#000" strokeOpacity="0.35" strokeWidth="1.4" /></>,
  // leaf
  herbs: <><path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z" {...F} /><path d="M6 18l8-8" stroke="#000" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round" /></>,
  // coin stack
  loot: <><ellipse cx="12" cy="8" rx="6" ry="2.6" {...F} /><path d="M6 8v4c0 1.4 2.7 2.6 6 2.6s6-1.2 6-2.6V8M6 12v4c0 1.4 2.7 2.6 6 2.6s6-1.2 6-2.6v-4" {...W} /></>,
  // warning triangle
  traps: <><path d="M12 4l9 15.5H3z" {...F} /><path d="M12 10v4" stroke="#000" strokeWidth="2" strokeLinecap="round" /><circle cx="12" cy="16.8" r="1.1" fill="#000" /></>,
  // key
  doors: <><circle cx="8" cy="12" r="3.5" {...W} /><path d="M11.5 12H20M17 12v3M20 12v2.5" {...W} /></>,
  // barrel
  breakables: <><path d="M7 5h10c1.3 4.6 1.3 9.4 0 14H7C5.7 14.4 5.7 9.6 7 5z" {...W} /><path d="M6.2 9.5h11.6M6.2 14.5h11.6" {...W} /></>,
  // plain dot
  other: <circle cx="12" cy="12" r="3.2" {...F} />,
  // flame
  decor: <path d="M12 3.5c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.4 1.3-3.6 2.4-4.6.2 1.7.9 2.6 1.8 3.1C11 9 11.4 6 12 3.5z" {...F} />,
};

export function CatIcon({ cat, size = 18, faded, ring }: { cat: Category; size?: number; faded?: boolean; ring?: boolean }) {
  const c = CATEGORIES.find(x => x.key === cat);
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      style={{ display: 'block', opacity: faded ? 0.35 : 1, overflow: 'visible' }}
    >
      <circle cx="12" cy="12" r="11.5" fill={c?.color || '#888'} stroke={ring ? '#fff' : 'rgba(0,0,0,0.85)'} strokeWidth={ring ? 2.5 : 1.5} />
      <g transform="translate(12 12) scale(0.72) translate(-12 -12)">{GLYPHS[cat]}</g>
    </svg>
  );
}
