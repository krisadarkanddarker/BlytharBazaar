import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Compendium - Blythar Bazaar',
  description: 'Dark and Darker compendium: monster stats by grade, item drop sources, dungeon spawn tables and more.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
