import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Dungeon Map - Blythar Bazaar', 'Search Dark and Darker dungeon rooms for chests, shrines, portals, ores, bosses and more.');

export default function MapLayout({ children }: { children: React.ReactNode }) {
  return children;
}
