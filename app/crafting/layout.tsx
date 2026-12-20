import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Crafting - Blythar Bazaar', 'Dark and Darker crafting profit calculator — resolved material costs, smelting and exchange math, and live market margins.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
