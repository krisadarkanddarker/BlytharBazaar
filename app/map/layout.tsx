import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Dungeon Map - Blythar Bazaar',
  description: 'Search Dark and Darker dungeon rooms for chests, shrines, portals, ores, bosses and more.',
};

export default function MapLayout({ children }: { children: React.ReactNode }) {
  return children;
}
