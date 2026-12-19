import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Trade Chat - Blythar Bazaar',
  description: 'Live Dark and Darker trade chat — watch sellers, search items and check prices while you negotiate.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
