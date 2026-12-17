import type { Metadata } from 'next';
import Header from '../components/Header';

export const metadata: Metadata = {
  title: 'About - Blythar Bazaar',
  description: 'What Blythar Bazaar is, what it does, and where its data comes from.',
};

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";

const FEATURES = [
  { title: 'Live Market', href: '/market', body: 'Every active listing on the Dark and Darker market — prices, attributes, and sellers, refreshed from live game data.' },
  { title: 'Item Check', href: '/item-check', body: 'Price-check any item with its rolled stats, browse comparable sales history, and see every live listing for that exact roll.' },
  { title: 'Watchlist', href: '/', body: 'Watch items from Item Check with target prices. Get a flashing row, an in-app notification, an email, or a chime when a matching listing hits your price.' },
  { title: 'Compendium', href: '/compendium', body: 'Every monster, boss, and loot container — stats, abilities, drop rates per gamemode, 3D models, and spawn locations linked straight into the dungeon map.' },
  { title: 'Crafting', href: '/crafting', body: 'All merchant recipes priced against live market values, a profit scanner that ranks every craft, and craft watches with profit alerts.' },
  { title: 'Kits & Community', href: '/kits', body: 'Share and discover gear kits, browse verified player profiles, and trade chat with the community.' },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen p-3 sm:p-8">
      <div className="max-w-[900px] mx-auto relative z-10">
        <Header />
        <header className="mb-10 text-center">
          <p className="text-xs font-semibold tracking-[0.25em] text-green-400" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>BLYTHAR BAZAAR</p>
          <h1 className="mt-2 text-4xl sm:text-5xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif, textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>About</h1>
          <p className="mt-3 text-[#d4b45f] italic max-w-xl mx-auto" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>
            A fan-made companion for Dark and Darker — market tools, item data, and community features in one place.
          </p>
        </header>

        <section className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8 mb-6">
          <h2 className="text-2xl font-bold text-[#e6c65a] mb-3" style={{ fontFamily: serif }}>What this is</h2>
          <div className="text-[#d8d2bd] leading-relaxed space-y-3">
            <p>
              Blythar Bazaar aggregates live Dark and Darker market data and game information into tools built for
              players: price checks that respect item rolls, a watchlist with real alerts, a compendium of every
              monster and loot source, and a crafting calculator that prices recipes against what materials actually
              cost right now.
            </p>
            <p>
              Everything on the site is free. Sign in to sync your watchlist, kits, and alerts across devices, get
              in-app notifications, and join the community features.
            </p>
          </div>
        </section>

        <section className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8 mb-6">
          <h2 className="text-2xl font-bold text-[#e6c65a] mb-4" style={{ fontFamily: serif }}>Features</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            {FEATURES.map(f => (
              <a key={f.href} href={f.href} className="group rounded-lg border border-white/10 bg-white/5 hover:border-[#e6c65a]/45 p-4 transition-colors">
                <h3 className="text-[#f3ecd0] font-bold group-hover:text-[#e6c65a] transition-colors">{f.title}</h3>
                <p className="text-white/70 text-sm leading-relaxed mt-1.5">{f.body}</p>
              </a>
            ))}
          </div>
        </section>

        <section className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8 mb-6">
          <h2 className="text-2xl font-bold text-[#e6c65a] mb-3" style={{ fontFamily: serif }}>Where the data comes from</h2>
          <div className="text-[#d8d2bd] leading-relaxed space-y-3">
            <p>
              Item, monster, merchant, and market data is provided by the DarkerDB project. Prices reflect live
              in-game listings and sales as reported by that service — they are estimates, not guarantees, and can
              lag or differ from what you see in-game.
            </p>
            <p>
              Crafting profit figures combine market averages with merchant prices and are shown with a confidence
              level. Rolls matter: a cheap listing may have terrible stats, so treat scanner results as a starting
              point, not a promise.
            </p>
          </div>
        </section>

        <section className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8">
          <h2 className="text-2xl font-bold text-[#e6c65a] mb-3" style={{ fontFamily: serif }}>Disclaimer</h2>
          <div className="text-[#d8d2bd] leading-relaxed space-y-3">
            <p>
              Blythar Bazaar is an unofficial fan project. It is not affiliated with, endorsed by, or connected to
              Ironmace or Dark and Darker. All game assets, item names, and trademarks belong to their respective
              owners.
            </p>
            <p className="text-white/60 text-sm">
              Found a bug or have an idea? Reach out through the community — patch notes and updates are posted on
              the <a href="/changelog" className="text-[#e6c65a] hover:underline">Patch Notes</a> page.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
