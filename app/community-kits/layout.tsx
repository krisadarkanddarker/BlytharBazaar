import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Community Kits - Blythar Bazaar',
  description: 'Browse and share Dark and Darker loadout kits — clone any build into the Kit Builder or simulate it in the Combat Sim.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
