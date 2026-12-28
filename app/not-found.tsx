import type { Metadata } from 'next';
import Link from 'next/link';
import Header from './components/Header';

export const metadata: Metadata = {
  title: 'Page not found - Blythar Bazaar',
};

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";

const LINKS = [
  { href: '/market', label: 'Live Market' },
  { href: '/item-check', label: 'Item Check' },
  { href: '/kits', label: 'Kits' },
  { href: '/map', label: 'Map' },
];

export default function NotFound() {
  return (
    <div className="min-h-screen p-3 sm:p-8">
      <div className="max-w-[820px] mx-auto relative z-10">
        <Header />
        <section className="bb-panel rounded-xl shadow-2xl p-6 sm:p-10 text-center">
          <p className="text-xs font-semibold tracking-[0.25em] text-green-400" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>404</p>
          <h1 className="mt-2 text-3xl sm:text-4xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif, textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>
            This page could not be found
          </h1>
          <p className="mt-3 text-white/70">The link may be old or mistyped. Try one of these instead.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href="/" className="px-5 py-2.5 rounded-lg bg-[#e6c65a] text-[#14110a] font-semibold hover:brightness-110 transition">Go home</Link>
            {LINKS.map(l => (
              <Link key={l.href} href={l.href} className="px-5 py-2.5 rounded-lg border border-[#e6c65a]/40 text-[#e6c65a] hover:bg-white/5 transition">{l.label}</Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
