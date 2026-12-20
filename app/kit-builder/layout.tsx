import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Kit Builder - Blythar Bazaar', 'Build a Dark and Darker loadout — class, perks, gear with rolled stats, live market pricing, and one-click Combat Sim.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
