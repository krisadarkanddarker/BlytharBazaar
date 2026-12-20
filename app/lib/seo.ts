import type { Metadata } from 'next';

// Shared link-preview tags for a page: title, description and the site card.
// Next replaces openGraph/twitter wholesale per segment, so every page that
// sets its own title passes it through here to keep the card in step.
// Per-item cards (a shared kit, item, monster or map room) come from worker/og.ts.
export const SITE_NAME = 'Blythar Bazaar';

export function pageMeta(title: string, description: string): Metadata {
  return {
    title,
    description,
    openGraph: { title, description, siteName: SITE_NAME, type: 'website', images: [{ url: '/logo.png', width: 166, height: 166, alt: SITE_NAME }] },
    twitter: { card: 'summary', title, description, images: ['/logo.png'] },
  };
}
