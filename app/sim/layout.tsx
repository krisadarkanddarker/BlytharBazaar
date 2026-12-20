import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Combat Sim - Blythar Bazaar', 'Dark and Darker combat simulator — load a kit, pick a monster or a rival build, and see swings-to-kill with real stat math.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
