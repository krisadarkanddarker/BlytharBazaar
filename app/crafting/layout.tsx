import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { pageMeta } from '../lib/seo';
import { CRAFTING_ENABLED } from '../lib/features';

export const metadata: Metadata = pageMeta('Crafting - Blythar Bazaar', 'Dark and Darker crafting profit calculator — resolved material costs, smelting and exchange math, and live market margins.');

export default function Layout({ children }: { children: React.ReactNode }) {
  if (!CRAFTING_ENABLED) notFound();
  return children;
}
