import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';
import Link from 'next/link';
import Header from '../components/Header';

export const metadata: Metadata = pageMeta('Kits - Blythar Bazaar', 'Build Dark and Darker loadouts, browse community kits, and simulate fights in the Combat Sim.');

const cards = [
  {
    href: '/kit-builder',
    title: 'Kit Builder',
    desc: 'Assemble a loadout slot by slot and price it on the live market.',
    accent: '#d4b45f',
  },
  {
    href: '/community-kits',
    title: 'Community Kits',
    desc: 'Loadouts players built and published — open one to load it into the builder.',
    accent: '#bea8f2',
  },
  {
    href: '/sim',
    title: 'Combat Sim',
    desc: 'Run a kit against any monster or another build — damage per swing, hits to kill, breakpoints.',
    accent: '#8f9cf5',
  },
];

export default function KitsHub() {
  return (
    <div className="min-h-screen p-3 sm:p-8" style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <div className="max-w-[900px] mx-auto relative z-10">
        <Header />
        <header className="mb-10 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold mb-2 text-[#f3ecd0]" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif", textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Kits</h1>
          <p className="text-[#d4b45f] italic" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Build your own or browse what the community published</p>
        </header>
        <div className="grid sm:grid-cols-2 gap-5">
          {cards.map(c => (
            <Link
              key={c.href}
              href={c.href}
              className="bb-panel bb-card group p-8 text-center"
              style={{ borderColor: `${c.accent}44` }}
            >
              <h2 className="text-2xl font-bold mb-3 transition-colors" style={{ color: c.accent, fontFamily: "Cinzel, serif" }}>{c.title}</h2>
              <p className="text-white/60 text-sm leading-relaxed">{c.desc}</p>
              <span className="inline-block mt-5 text-xs font-bold tracking-widest uppercase opacity-60 group-hover:opacity-100 transition-opacity" style={{ color: c.accent }}>Open →</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
