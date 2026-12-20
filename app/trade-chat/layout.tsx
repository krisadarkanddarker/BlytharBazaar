import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Trade Chat - Blythar Bazaar', 'Live Dark and Darker trade chat — watch sellers, search items and check prices while you negotiate.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
