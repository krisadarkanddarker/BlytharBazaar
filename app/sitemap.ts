import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://krisa-market.blytharbazaar.workers.dev';
  const pages = ['', 'market', 'trade-chat', 'item-check', 'kits', 'map', 'community-kits', 'kit-builder', 'price-check', 'item', 'changelog', 'about', 'compendium', 'crafting', 'quests'];
  return pages.map(path => ({
    url: path ? `${baseUrl}/${path}` : baseUrl,
    lastModified: new Date(),
    changeFrequency: 'hourly' as const,
    priority: path === '' ? 1 : 0.8,
  }));
}
