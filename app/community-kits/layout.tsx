import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';

export const metadata: Metadata = pageMeta('Community Kits - Blythar Bazaar', 'Browse and share Dark and Darker loadout kits — clone any build into the Kit Builder or simulate it in the Combat Sim.');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
