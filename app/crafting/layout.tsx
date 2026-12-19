import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Crafting - Blythar Bazaar',
  description: 'Dark and Darker crafting profit calculator — resolved material costs, smelting and exchange math, and live market margins.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
