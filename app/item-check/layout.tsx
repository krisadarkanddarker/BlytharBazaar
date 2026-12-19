import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Item Check - Blythar Bazaar',
  description: 'Look up any Dark and Darker item: stat rolls, rarity bands, market value and where it drops.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
