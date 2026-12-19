import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Kit Builder - Blythar Bazaar',
  description: 'Build a Dark and Darker loadout — class, perks, gear with rolled stats, live market pricing, and one-click Combat Sim.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
