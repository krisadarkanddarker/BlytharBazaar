import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Compendium - Blythar Bazaar', 'Dark and Darker compendium: monster stats by grade, item drop sources, dungeon spawn tables and more.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
