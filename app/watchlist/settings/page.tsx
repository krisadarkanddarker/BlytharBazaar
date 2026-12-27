import type { Metadata } from 'next';
import { pageMeta } from '../../lib/seo';
import Header from '../../components/Header';
import WatchSettings from './WatchSettings';

export const metadata: Metadata = pageMeta('Watchlist Alerts - Blythar Bazaar', 'Choose how Blythar Bazaar tells you a watched item hit your target price: email, Discord or sound.');

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";

export default function WatchSettingsPage() {
  return (
    <div className="min-h-screen p-3 sm:p-8">
      <div className="max-w-[720px] mx-auto relative z-10">
        <Header />
        <header className="mb-6 text-center">
          <h1 className="text-3xl sm:text-4xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif, textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Watchlist Alerts</h1>
          <p className="mt-2 text-[#d4b45f] text-sm sm:text-base">How you hear about a watched item hitting your target price</p>
        </header>
        <WatchSettings />
      </div>
    </div>
  );
}
