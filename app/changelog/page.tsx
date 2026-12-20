import type { Metadata } from 'next';
import { pageMeta } from '../lib/seo';
import Header from '../components/Header';
import { RELEASES, formatNoteDate } from '../lib/changelog';
import AllPosts from './AllPosts';

export const metadata: Metadata = pageMeta('Patch Notes - Blythar Bazaar', 'Every Blythar Bazaar update, newest first.');

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";

export default function ChangelogPage() {
  return (
    <div className="min-h-screen p-3 sm:p-8">
      <div className="max-w-[900px] mx-auto relative z-10">
        <Header />
        <header className="mb-8 text-center">
          <p className="text-xs font-semibold tracking-[0.25em] text-green-400" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>BLYTHAR BAZAAR</p>
          <h1 className="mt-2 text-4xl sm:text-5xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif, textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>Patch Notes</h1>
          <p className="mt-2 text-[#d4b45f] italic" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>Every change to the site, newest first</p>
        </header>

        {RELEASES.length > 1 && (
          <nav aria-label="Releases" className="mb-6 flex flex-wrap justify-center gap-2">
            {RELEASES.map(r => (
              <a key={r.slug} href={`#${r.slug}`} className="px-3 py-1.5 rounded-md border border-[#e6c65a]/35 text-[#e6c65a] text-sm hover:bg-[#e6c65a]/10">{r.title}</a>
            ))}
          </nav>
        )}

        <div className="space-y-8">
          {RELEASES.map((r, i) => (
            <article key={r.slug} id={r.slug} className="bb-panel rounded-xl shadow-2xl p-5 sm:p-8 scroll-mt-24" data-testid="release">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[#e6c65a]/25 pb-4 mb-5">
                <h2 className="text-3xl sm:text-4xl font-bold text-[#e6c65a]" style={{ fontFamily: serif }}>
                  {r.title} Patch Notes
                </h2>
                <div className="flex items-center gap-2">
                  {i === 0 && <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-green-500/20 text-green-300">Latest</span>}
                  <time dateTime={r.date} className="text-white/55 text-sm">{formatNoteDate(r.date)}</time>
                </div>
              </div>
              <p className="text-[#d8d2bd] leading-relaxed mb-6">{r.summary}</p>

              {r.sections.map(sec => (
                <section key={sec.title} className="mb-7 last:mb-0">
                  <h3 className="text-xl sm:text-2xl font-bold text-[#f3ecd0] mb-3 pl-3 border-l-4 border-[#e6c65a]" style={{ fontFamily: serif }}>{sec.title}</h3>
                  {sec.groups.map((g, gi) => (
                    <div key={g.title || gi} className="mb-4 last:mb-0">
                      {g.title && <h4 className="text-[#e6c65a] font-bold uppercase tracking-[0.12em] text-sm mt-4 mb-2">{g.title}</h4>}
                      <ul className="list-disc pl-5 space-y-1.5 text-white/80 text-[15px] leading-relaxed marker:text-[#e6c65a]/70">
                        {g.items.map(it => <li key={it}>{it}</li>)}
                      </ul>
                    </div>
                  ))}
                </section>
              ))}
            </article>
          ))}
        </div>

        <AllPosts />
      </div>
    </div>
  );
}
