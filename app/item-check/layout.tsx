import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Item Check - Blythar Bazaar', 'Look up any Dark and Darker item: stat rolls, rarity bands, market value and where it drops.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
