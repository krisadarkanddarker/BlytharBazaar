import { NextResponse } from 'next/server';
import { BULLETIN, RELEASES } from '../../lib/changelog';

export const dynamic = 'force-dynamic';

// Public feed of site bulletin posts + patch-note releases.
// Used by the Discord bot to mirror new announcements into the server.
export async function GET() {
  const posts = [
    // Skip bulletin posts that just point at the changelog — the release
    // entry itself covers them and would double-announce in Discord.
    ...BULLETIN.filter(p => !p.href.startsWith('/changelog')).map(p => ({ key: `b-${p.date}-${p.title}`, tag: p.tag, title: p.title, body: p.body, href: p.href, date: p.date })),
    ...RELEASES.map(r => ({ key: `r-${r.slug}`, tag: 'Patch Notes', title: `${r.title} Patch Notes`, body: r.summary, href: `/changelog#${r.slug}`, date: r.date })),
  ];
  return NextResponse.json({ posts }, { headers: { 'cache-control': 'public, max-age=300' } });
}
