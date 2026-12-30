import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';
import Link from 'next/link';
import Header from '../components/Header';
import { CRAFTING_ENABLED } from '../lib/features';

export const metadata: Metadata = pageMeta('About - Blythar Bazaar', 'About Krisa and Blythar Bazaar, a free fan companion for Dark and Darker.');

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";
const KRISA_PROFILE = '/rooms/u/HYmOt8cegF881vI3';
const KRISA_AVATAR = '/rooms/api/avatar/HYmOt8cegF881vI3?v=1797552829604';
const DND_SITE = 'https://www.darkanddarker.com/';

const FEATURES = [
  { title: 'Live Market', href: '/market', body: 'Every active marketplace listing, searchable by item, rarity, slot and rolled stats, plus Discord player trades.' },
  { title: 'Live Trade Chat', href: '/trade-chat', body: 'What players are buying and selling right now, with item tooltips and one-click price checks.' },
  { title: 'Item Check', href: '/item-check', body: 'Price-check any roll, browse sale history and sparkline trends, and watch items with target-price alerts.' },
  { title: 'Quest Log', href: '/quests', body: 'Every quest objective and reward, filterable by merchant, with unlock chains and links into the map, compendium and market.' },
  { title: 'Kits', href: '/kits', body: 'Player-built gear loadouts you can copy, rate and share, including community kit creation tools.' },
  { title: 'Combat Sim', href: '/sim', body: 'Run a kit against any monster or a rival build — damage per swing, hits to kill, and stat breakpoints that flip fights.' },
  { title: 'Map', href: '/map', body: 'Every room on a floor at once: spawn filters, monster and chest odds, pins you can share with friends.' },
  { title: 'Compendium', href: '/compendium', body: 'Every monster, boss, container and drop source with stats, loot tables and 3D models.' },
  { title: 'Crafting', href: '/crafting', body: 'All merchant recipes priced against live market values, profit-ranked, with craft alerts when margins flip.' },
  { title: 'Rooms', href: '/rooms', body: 'The Room Board: find players to run dungeons with, with verified characters, host ratings and room chat.' },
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
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={KRISA_AVATAR}
            alt="Krisa's profile picture"
            className="mx-auto mb-5 w-32 h-32 sm:w-40 sm:h-40 rounded-full object-cover border-2 border-[#e6c65a]/50 shadow-xl"
          />
          <p className="text-[#d8d2bd] leading-relaxed max-w-2xl mx-auto">
            Welcome to Blythar Bazaar! I am <a href={KRISA_PROFILE} className="text-[#e6c65a] font-semibold hover:underline">Krisa</a>, the creator of this website.
            I am a Knight, Warden, and IRONGUARD member for <a href={DND_SITE} target="_blank" rel="noopener noreferrer" className="text-[#e6c65a] font-semibold hover:underline">Dark and Darker</a>, and a longtime fan of this game.
          </p>
          <p className="text-[#d8d2bd] leading-relaxed max-w-2xl mx-auto mt-4">
            Blythar Bazaar is a fan-made companion for <a href={DND_SITE} target="_blank" rel="noopener noreferrer" className="text-[#f3ecd0] font-semibold hover:underline">Dark and Darker</a>.
            It gathers live market prices, item data, dungeon maps, crafting recipes and quest information into one place,
            so you can price a roll, plan a run, or work out whether a craft is worth your time before you delve into the dungeon.
          </p>
          <p className="text-[#f3ecd0] font-semibold mt-4">
            My goal is to provide vital information to the game in a convenient and visually appealing way.
            Blythar Bazaar will <span className="text-green-300">NEVER be monetized</span> and will remain free for all players to use.
          </p>
          <a
            href="https://discord.gg/w4uUhQK3w8"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block mt-5 px-6 py-2.5 rounded-lg font-bold text-[#dfe4ff] bg-[#8f9cf5]/20 border border-[#8f9cf5]/60 hover:bg-[#8f9cf5]/35 transition-colors"
          >
            💬 Join our Discord server
          </a>
          <p className="text-white/40 text-xs mt-3">Trade chat, LFG, and the Skeleton Merchant bot. Link your account on your profile page to get watchlist and craft alerts as DMs.</p>
        </section>

        <section className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8">
          <h2 className="text-2xl font-bold text-[#e6c65a] mb-4 text-center" style={{ fontFamily: serif }}>Vital features</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {FEATURES.filter(f => CRAFTING_ENABLED || f.href !== '/crafting').map(f => {
              const C = f.href.startsWith('/rooms') ? 'a' : Link;
              return (
                <C key={f.href} href={f.href} className="group rounded-lg border border-white/10 bg-white/5 hover:border-[#e6c65a]/45 p-4 transition-colors">
                  <h3 className="text-[#f3ecd0] font-bold group-hover:text-[#e6c65a] transition-colors">{f.title}</h3>
                  <p className="text-white/70 text-sm leading-relaxed mt-1">{f.body}</p>
                </C>
              );
            })}
          </div>
          <p className="text-white/40 text-xs text-center mt-6">
            Unofficial fan project, not affiliated with Ironmace. Data via DarkerDB; prices are estimates.
          </p>
        </section>
      </div>
    </div>
  );
}
