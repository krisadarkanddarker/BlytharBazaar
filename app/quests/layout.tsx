import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Quest Log - Blythar Bazaar',
  description: 'Every Dark and Darker quest, objective and reward in unlock order — storylines by merchant, dailies, weeklies and seasonal events.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
