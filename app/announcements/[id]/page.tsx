'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Header from '../../components/Header';
import { renderDiscordMd } from '../../lib/discordMd';

type Announcement = {
  id: string; author: string; content: string;
  image?: string | null; link?: string | null; created_at: number;
};

const DISCORD_INVITE = 'https://discord.gg/w4uUhQK3w8';
const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";

export default function AnnouncementPage() {
  const { id } = useParams<{ id: string }>();
  const [ann, setAnn] = useState<Announcement | null>(null);
  const [state, setState] = useState<'loading' | 'found' | 'missing'>('loading');

  useEffect(() => {
    let cancelled = false;
    fetch('/rooms/api/discord/announcements')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled) return;
        const found = (d?.announcements || []).find((a: Announcement) => a.id === id) || null;
        setAnn(found);
        setState(found ? 'found' : 'missing');
      })
      .catch(() => { if (!cancelled) setState('missing'); });
    return () => { cancelled = true; };
  }, [id]);

  const date = ann ? new Date(ann.created_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
  const discordHref = ann?.link || DISCORD_INVITE;

  return (
    <div className="min-h-screen p-3 sm:p-8">
      <div className="max-w-[720px] mx-auto relative z-10">
        <Header />
        <div className="mb-4">
          <Link href="/" className="text-xs text-[#e6c65a]/80 hover:text-[#e6c65a] underline underline-offset-2">← Back to Blythar Bazaar</Link>
        </div>

        {state === 'loading' && <p className="text-white/50 text-sm">Loading announcement…</p>}
        {state === 'missing' && (
          <section className="bb-panel rounded-xl shadow-2xl p-6 text-center">
            <h1 className="text-2xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif }}>Announcement not found</h1>
            <p className="text-white/60 text-sm mt-2">It may have been removed, or the link is wrong.</p>
          </section>
        )}
        {state === 'found' && ann && (
          <article className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8">
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              <span className="inline-block text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-green-500/20 text-green-300">Announcement</span>
              <span className="text-white/40 text-xs">{date}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#f3ecd0] mb-1" style={{ fontFamily: serif }}>{ann.author || 'Discord'}</h1>
            <div className="text-white/70 text-base mt-4">{renderDiscordMd(ann.content)}</div>
            {ann.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={ann.image} alt="" className="mt-4 max-h-[480px] w-auto rounded-lg border border-white/10 object-cover" />
            )}
            <div className="mt-6 pt-4 border-t border-white/10 flex items-center gap-3 flex-wrap">
              <a
                href={discordHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-xs font-bold px-3 py-1.5 rounded-md bg-[#8f9cf5]/20 border border-[#8f9cf5]/50 text-[#b9c2ff] hover:bg-[#8f9cf5]/30 transition-colors"
              >View in Discord ↗</a>
              <span className="text-white/40 text-xs">Posted in #community-announcements</span>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
