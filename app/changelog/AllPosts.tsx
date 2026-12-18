'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BULLETIN, RELEASES, formatNoteDate } from '../lib/changelog';
import { renderDiscordMd } from '../lib/discordMd';

type DcAnn = { id: string; author: string; content: string; image?: string | null; link?: string | null; created_at: number };

export default function AllPosts() {
  const [anns, setAnns] = useState<DcAnn[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch('/rooms/api/discord/announcements')
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled && d?.announcements) setAnns(d.announcements); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const posts = [
    ...BULLETIN.map(p => ({ key: 'b-' + p.title, date: p.date, tag: p.tag, title: p.title, body: p.body, href: p.href, cta: p.cta })),
    ...RELEASES.map(r => ({ key: 'r-' + r.slug, date: r.date, tag: 'Patch Notes', title: `${r.title} Patch Notes`, body: r.summary, href: `#${r.slug}`, cta: 'Read the notes' })),
    ...anns.map(a => ({ key: 'dc-' + a.id, date: new Date(a.created_at).toISOString().slice(0, 10), tag: 'Announcement', title: a.author || 'Discord', body: a.content, href: '/announcements/' + a.id, cta: 'Open announcement' })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section className="mt-12" aria-labelledby="all-posts">
      <h2 id="all-posts" className="text-2xl sm:text-3xl font-bold text-[#e6c65a] mb-4" style={{ fontFamily: "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif" }}>All posts</h2>
      <div className="bb-panel rounded-xl shadow-2xl divide-y divide-white/10">
        {posts.map(p => (
          <div key={p.key} className="flex items-start gap-3 px-4 py-3">
            <div className="shrink-0 w-20 sm:w-24 pt-0.5">
              <span className={`inline-block text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${p.tag === 'Patch Notes' ? 'bg-[#e6c65a]/20 text-[#f3dc8a]' : 'bg-green-500/20 text-green-300'}`}>{p.tag}</span>
              <time className="block mt-1 text-white/40 text-[11px] leading-tight">{formatNoteDate(p.date)}</time>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-white font-bold leading-snug">{p.title}</p>
              <div className="text-white/55 text-sm mt-0.5 leading-snug line-clamp-2">{renderDiscordMd(p.body)}</div>
            </div>
            <Link href={p.href} className="shrink-0 self-center text-xs font-bold px-3 py-1.5 rounded-md bg-[#e6c65a]/15 border border-[#e6c65a]/40 text-[#f3dc8a] hover:bg-[#e6c65a]/25 transition-colors whitespace-nowrap">{p.cta} →</Link>
          </div>
        ))}
      </div>
    </section>
  );
}
