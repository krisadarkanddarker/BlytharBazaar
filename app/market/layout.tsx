import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Live Market - Blythar Bazaar', 'Live Dark and Darker marketplace listings with fair-value estimates, price history and item search.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
