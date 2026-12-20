import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Quest Log - Blythar Bazaar', 'Every Dark and Darker quest, objective and reward in unlock order — storylines by merchant, dailies, weeklies and seasonal events.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
