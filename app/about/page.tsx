import type { Metadata } from 'next';
import Header from '../components/Header';

export const metadata: Metadata = {
  title: 'About - Blythar Bazaar',
  description: 'What Blythar Bazaar is and what it does.',
};

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";

const FEATURES = [
  { title: 'Live Market', href: '/market', body: 'Every active listing, searchable by item, rarity, slot and stats.' },
  { title: 'Item Check', href: '/item-check', body: 'Price-check any roll, browse sale history, watch items with target-price alerts.' },
  { title: 'Compendium', href: '/compendium', body: 'Every monster, boss, container and drop source — with 3D models and dungeon maps.' },
  { title: 'Crafting', href: '/crafting', body: 'All merchant recipes priced against live market values, profit-ranked.' },
  { title: 'Quest Log', href: '/quests', body: 'Every quest objective and reward, linked into the map, compendium and market.' },
  { title: 'Community', href: '/kits', body: 'Gear kits, verified player profiles, trade chat and notifications.' },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen p-3 sm:p-8">
      <div className="max-w-[820px] mx-auto relative z-10">
        <Header />
        <header className="mb-8 text-center">
          <p className="text-xs font-semibold tracking-[0.25em] text-green-400" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>BLYTHAR BAZAAR</p>
          <h1 className="mt-2 text-4xl sm:text-5xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif, textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>About</h1>
        </header>

        <section className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8 mb-6 text-center">
          <p className="text-[#d8d2bd] leading-relaxed max-w-2xl mx-auto">
            Blythar Bazaar is a fan-made companion for <span className="text-[#f3ecd0] font-semibold">Dark and Darker</span>.
            It gathers live market prices, item data, dungeon maps, crafting recipes and quest information into one
            place, so you can price a roll, plan a run, or work out whether a craft is worth your time — before you
            load into the game.
          </p>
          <p className="text-white/50 text-sm mt-3">Free to use. Sign in to sync your watchlist, kits and alerts across devices.</p>
          <a
            href="https://discord.gg/w4uUhQK3w8"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block mt-5 px-6 py-2.5 rounded-lg font-bold text-[#dfe4ff] bg-[#8f9cf5]/20 border border-[#8f9cf5]/60 hover:bg-[#8f9cf5]/35 transition-colors"
          >
            💬 Join our Discord server
          </a>
          <p className="text-white/40 text-xs mt-3">Trade chat, LFG, and the Skeleton Merchant bot — link your account on your profile page to get watchlist and craft alerts as DMs.</p>
        </section>

        <section className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8">
          <h2 className="text-2xl font-bold text-[#e6c65a] mb-4 text-center" style={{ fontFamily: serif }}>Vital features</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {FEATURES.map(f => (
              <a key={f.href} href={f.href} className="group rounded-lg border border-white/10 bg-white/5 hover:border-[#e6c65a]/45 p-4 transition-colors">
                <h3 className="text-[#f3ecd0] font-bold group-hover:text-[#e6c65a] transition-colors">{f.title}</h3>
                <p className="text-white/70 text-sm leading-relaxed mt-1">{f.body}</p>
              </a>
            ))}
          </div>
          <p className="text-white/40 text-xs text-center mt-6">
            Unofficial fan project — not affiliated with Ironmace. Data via DarkerDB; prices are estimates.
          </p>
        </section>
      </div>
    </div>
  );
}
