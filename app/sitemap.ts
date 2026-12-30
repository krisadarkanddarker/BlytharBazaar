import type { MetadataRoute } from 'next';
import { CRAFTING_ENABLED } from './lib/features';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://blytharbazaar.com';
  const pages = ['', 'market', 'trade-chat', 'item-check', 'kits', 'map', 'community-kits', 'kit-builder', 'changelog', 'about', 'compendium', 'crafting', 'quests', 'sim', 'rooms'].filter(p => CRAFTING_ENABLED || p !== 'crafting');
  return pages.map(path => ({
    url: path ? `${baseUrl}/${path}` : baseUrl,
    lastModified: new Date(),
    changeFrequency: 'hourly' as const,
    priority: path === '' ? 1 : 0.8,
  }));
}
