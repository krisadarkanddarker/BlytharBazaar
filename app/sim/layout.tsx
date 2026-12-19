import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Combat Sim - Blythar Bazaar',
  description: 'Dark and Darker combat simulator — load a kit, pick a monster or a rival build, and see swings-to-kill with real stat math.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
