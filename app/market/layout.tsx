import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Live Market - Blythar Bazaar',
  description: 'Live Dark and Darker marketplace listings with fair-value estimates, price history and item search.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
