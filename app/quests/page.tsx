'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Header from '../components/Header';
import Loader from '../components/Loader';
import LoadError from '../components/LoadError';
import {
  loadQuests, syncQuestLog, loadQuestLog, saveQuestLog,
  objectiveView, rewardEntries, rewardName, rewardLinks,
  toggleObjective, toggleQuestDone, questProgress,
  allDungeons, dungeonInfo, type Quest, type QuestProgress,
} from '../lib/quests';

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";

const TYPE_LABEL: Record<string, string> = {
  explore: 'Explore', fetch: 'Fetch', use_item: 'Use item',
  kill: 'Kill', props: 'Interact', survive: 'Survive',
};

function Badge({ children, tone = 'gold' }: { children: React.ReactNode; tone?: 'gold' | 'green' | 'red' | 'dim' }) {
  const cls = {
    gold: 'bg-[#e6c65a]/15 text-[#e8c35a] border-[#e6c65a]/40',
    green: 'bg-green-500/15 text-green-300 border-green-500/40',
    red: 'bg-red-500/15 text-red-300 border-red-500/40',
    dim: 'bg-white/5 text-white/60 border-white/20',
  }[tone];
  return <span className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${cls}`}>{children}</span>;
}

export default function QuestsPage() {
  const [quests, setQuests] = useState<Quest[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [log, setLog] = useState<QuestProgress>({});
  const [tab, setTab] = useState<'quests' | 'dailies' | 'progress'>('quests');
  const [q, setQ] = useState('');
  const [dungeon, setDungeon] = useState('');
  const [otype, setOtype] = useState('');
  const [open, setOpen] = useState<Quest | null>(null);
  const [showDone, setShowDone] = useState(false);

  useEffect(() => {
    setLog(loadQuestLog());
    syncQuestLog();
    const h = () => setLog(loadQuestLog());
    window.addEventListener('quest-log-changed', h);
    window.addEventListener('storage', h);
    return () => { window.removeEventListener('quest-log-changed', h); window.removeEventListener('storage', h); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadQuests((done, total) => { if (!cancelled) setProgress({ done, total }); })
      .then(list => { if (!cancelled) { setQuests(list); setProgress(null); } })
      .catch(() => { if (!cancelled) setErr("Couldn't load the quest list."); });
    return () => { cancelled = true; };
  }, []);

  const mutate = (fn: (l: QuestProgress) => QuestProgress) => {
    setLog(prev => { const next = fn(prev); saveQuestLog(next); return next; });
  };

  // Dungeon tags actually used by quests, mapped to friendly names.
  const usedDungeons = useMemo(() => {
    const s = new Set<string>();
    for (const quest of quests || []) for (const o of quest.objectives || []) for (const t of o.dungeon_tags || []) s.add(t);
    return allDungeons().filter(d => s.has(d.tag));
  }, [quests]);

  const usedTypes = useMemo(() => {
    const s = new Set<string>();
    for (const quest of quests || []) for (const o of quest.objectives || []) if (o.content_type) s.add(o.content_type);
    return [...s].sort();
  }, [quests]);

  const filtered = useMemo(() => {
    if (!quests) return [];
    const term = q.trim().toLowerCase();
    return quests.filter(quest => {
      if (tab === 'dailies' && !quest.is_daily) return false;
      if (tab === 'quests' && quest.is_daily) return false;
      if (!showDone && log[quest.id]?.d) return false;
      if (dungeon && !(quest.objectives || []).some(o => (o.dungeon_tags || []).includes(dungeon))) return false;
      if (otype && !(quest.objectives || []).some(o => o.content_type === otype)) return false;
      if (term) {
        const hay = `${quest.title} ${quest.description} ${(quest.objectives || []).map(o => objectiveView(o).text).join(' ')}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [quests, q, dungeon, otype, tab, log, showDone]);

  // Group by chapter, ordered by each chapter's lowest quest order.
  const groups = useMemo(() => {
    const map = new Map<string, Quest[]>();
    for (const quest of filtered) {
      const key = quest.chapter_title || 'Other';
      const l = map.get(key) || [];
      l.push(quest);
      map.set(key, l);
    }
    return [...map.entries()]
      .map(([title, list]) => ({
        title,
        quests: list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
        minOrder: Math.min(...list.map(x => x.order ?? 0)),
      }))
      .sort((a, b) => a.minOrder - b.minOrder || a.title.localeCompare(b.title));
  }, [filtered]);

  const tracked = useMemo(() => {
    if (!quests) return [];
    return quests
      .filter(qs => log[qs.id])
      .map(qs => ({ q: qs, p: questProgress(qs, log) }))
      .sort((a, b) => b.p.pct - a.p.pct || a.q.title.localeCompare(b.q.title));
  }, [quests, log]);

  const doneCount = useMemo(() => quests?.filter(qt => log[qt.id]?.d).length || 0, [quests, log]);

  return (
    <div className="min-h-screen p-3 sm:p-8">
      <div className="max-w-[1100px] mx-auto relative z-10">
        <Header />
        <header className="mb-6 text-center">
          <p className="text-xs font-semibold tracking-[0.25em] text-green-400" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>BLYTHAR BAZAAR</p>
          <h1 className="mt-2 text-4xl sm:text-5xl font-bold text-[#f3ecd0] inline-block" style={{ fontFamily: serif, textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>
            Quest Log
            <span aria-label="Beta" className="inline-block ml-2 align-middle px-1.5 py-0.5 border border-[#ef4444] rounded-sm text-[#ef4444] text-[10px] font-extrabold uppercase tracking-[0.15em] leading-none select-none" style={{ transform: 'rotate(-12deg)', fontFamily: 'Inter, system-ui, sans-serif', textShadow: 'none', background: 'rgba(0,0,0,0.35)' }}>Beta</span>
          </h1>
          <p className="mt-2 text-[#d4b45f] italic" style={{ textShadow: '1px 1px 4px rgba(0,0,0,0.8)' }}>
            Every quest, objective and reward — check them off as you run them{quests ? ` · ${doneCount} done` : ''}
          </p>
        </header>

        {/* Tabs */}
        <div className="flex items-center gap-1 mb-4 justify-center">
          {([['quests', 'Quests'], ['dailies', 'Dailies'], ['progress', 'My Progress']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${tab === k ? 'bg-[#e6c65a]/15 text-[#e8c35a] border border-[#e6c65a]/40' : 'text-white/60 border border-transparent hover:text-white/90'}`}>
              {label}
            </button>
          ))}
        </div>

        {tab !== 'progress' && (
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <input
              value={q} onChange={e => setQ(e.target.value)}
              placeholder="Search quests or objectives..."
              className="flex-1 min-w-[200px] px-3 py-2 bg-white/5 border border-white/15 rounded-lg text-sm text-white placeholder-white/35 focus:outline-none focus:border-[#e6c65a]/50"
            />
            <select value={dungeon} onChange={e => setDungeon(e.target.value)}
              className="px-3 py-2 bg-[#14181f] border border-white/15 rounded-lg text-sm text-white/85 focus:outline-none">
              <option value="">All dungeons</option>
              {usedDungeons.map(d => <option key={d.tag} value={d.tag}>{d.name}</option>)}
            </select>
            <select value={otype} onChange={e => setOtype(e.target.value)}
              className="px-3 py-2 bg-[#14181f] border border-white/15 rounded-lg text-sm text-white/85 focus:outline-none">
              <option value="">All objectives</option>
              {usedTypes.map(t => <option key={t} value={t}>{TYPE_LABEL[t] || t}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-xs text-white/60 cursor-pointer select-none">
              <input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} className="accent-[#e6c65a]" />
              Show completed
            </label>
          </div>
        )}

        {err && <LoadError compact message={err} onRetry={() => window.location.reload()} />}
        {!quests && !err && (
          <div className="text-center py-16">
            <Loader size={40} />
            <p className="text-[#d4b45f] mt-3 text-sm">Loading {progress ? `${progress.done} of ~${progress.total} quests` : 'the quest log'}...</p>
          </div>
        )}

        {/* Quest list grouped by chapter */}
        {quests && tab !== 'progress' && (
          groups.length === 0 ? (
            <div className="bb-panel rounded-xl p-10 text-center text-white/50 italic">No quests match those filters.</div>
          ) : (
            groups.map(g => (
              <section key={g.title} className="mb-8">
                <h2 className="text-[#e6c65a] font-bold text-lg mb-3 pl-3 border-l-4 border-[#e6c65a]/60" style={{ fontFamily: serif }}>{g.title}</h2>
                <div className="grid sm:grid-cols-2 gap-3">
                  {g.quests.map(quest => {
                    const p = questProgress(quest, log);
                    const st = log[quest.id];
                    const trackedQ = !!st && (st.d || Object.keys(st.o || {}).length > 0);
                    return (
                      <button key={quest.id} onClick={() => setOpen(quest)}
                        className="bb-panel rounded-xl p-4 text-left hover:border-[#e6c65a]/40 transition-colors group">
                        <div className="flex items-start gap-3">
                          {quest.icon_url
                            ? <img src={quest.icon_url} alt="" className="w-10 h-10 object-contain shrink-0 mt-0.5" />
                            : <div className="w-10 h-10 rounded bg-white/5 shrink-0 mt-0.5" />}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className={`font-bold text-[#f3ecd0] group-hover:text-[#e8c35a] transition-colors ${st?.d ? 'line-through opacity-60' : ''}`}>{quest.title}</p>
                              {quest.is_daily && <Badge tone="green">Daily</Badge>}
                              {quest.is_repeatable && !quest.is_daily && <Badge tone="dim">Repeatable</Badge>}
                              {quest.is_new && <Badge tone="red">New</Badge>}
                              {quest.is_changed && !quest.is_new && <Badge tone="gold">Changed</Badge>}
                            </div>
                            <p className="text-white/55 text-xs mt-1 line-clamp-2">{quest.description}</p>
                            <div className="flex items-center gap-2 mt-2">
                              <span className="text-white/40 text-[11px]">{(quest.objectives || []).length} objective{(quest.objectives || []).length === 1 ? '' : 's'}</span>
                              {trackedQ && (
                                <span className="flex items-center gap-1.5 flex-1 max-w-[120px]">
                                  <span className="h-1 flex-1 rounded bg-white/10 overflow-hidden">
                                    <span className={`block h-full ${st?.d ? 'bg-green-400' : 'bg-[#e6c65a]'}`} style={{ width: `${st?.d ? 100 : p.pct * 100}%` }} />
                                  </span>
                                  <span className="text-[10px] text-white/50 tabular-nums">{st?.d ? 'done' : `${p.done}/${p.total}`}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))
          )
        )}

        {/* Progress tab */}
        {quests && tab === 'progress' && (
          <div className="bb-panel rounded-xl p-5">
            {tracked.length === 0 ? (
              <p className="text-white/50 italic text-sm text-center py-8">Nothing tracked yet — open a quest and tick off objectives, or hit “Track quest”.</p>
            ) : (
              <div className="space-y-2">
                {tracked.map(({ q: quest, p }) => {
                  const st = log[quest.id];
                  return (
                    <button key={quest.id} onClick={() => setOpen(quest)}
                      className="w-full flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left hover:border-[#e6c65a]/40 transition-colors">
                      {quest.icon_url && <img src={quest.icon_url} alt="" className="w-8 h-8 object-contain shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-bold text-[#f3ecd0] ${st?.d ? 'line-through opacity-60' : ''}`}>{quest.title}</p>
                        <p className="text-[11px] text-white/45">{quest.chapter_title || 'Other'}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="h-1.5 w-24 rounded bg-white/10 overflow-hidden">
                          <span className={`block h-full ${st?.d ? 'bg-green-400' : 'bg-[#e6c65a]'}`} style={{ width: `${st?.d ? 100 : p.pct * 100}%` }} />
                        </span>
                        <span className="text-xs text-white/60 tabular-nums w-14 text-right">{st?.d ? 'Done' : `${p.done}/${p.total}`}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quest detail modal */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={() => setOpen(null)}>
          <div className="bb-panel rounded-2xl max-w-[640px] w-full max-h-[85vh] overflow-y-auto p-6 relative" onClick={e => e.stopPropagation()}>
            <button onClick={() => setOpen(null)} className="absolute top-4 right-4 text-white/40 hover:text-white text-2xl leading-none">×</button>
            <div className="flex items-start gap-4 mb-4">
              {open.icon_url && <img src={open.icon_url} alt="" className="w-14 h-14 object-contain shrink-0" />}
              <div>
                <h2 className="text-2xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif }}>{open.title}</h2>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-white/50 text-xs">{open.chapter_title || 'Other'}</span>
                  {open.is_daily && <Badge tone="green">Daily</Badge>}
                  {open.is_repeatable && !open.is_daily && <Badge tone="dim">Repeatable</Badge>}
                  {open.is_new && <Badge tone="red">New in {open.patch_name || 'latest patch'}</Badge>}
                  {open.is_changed && !open.is_new && <Badge tone="gold">Changed in {open.patch_name || 'latest patch'}</Badge>}
                </div>
              </div>
            </div>
            <p className="text-white/75 text-sm leading-relaxed mb-5">{open.description}</p>

            {/* Objectives checklist */}
            <h3 className="text-[#e6c65a] font-bold text-sm uppercase tracking-wider mb-2">Objectives</h3>
            <div className="space-y-1.5 mb-5">
              {(open.objectives || []).map(o => {
                const v = objectiveView(o);
                const checked = !!log[open.id]?.o?.[o.id];
                return (
                  <div key={o.id} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 ${checked ? 'border-green-500/30 bg-green-500/5' : 'border-white/10 bg-white/[0.03]'}`}>
                    <input
                      type="checkbox" checked={checked}
                      onChange={() => mutate(l => toggleObjective(l, open.id, o.id))}
                      className="mt-1 accent-[#e6c65a] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm ${checked ? 'text-white/45 line-through' : 'text-white/85'}`}>{v.text}</p>
                      {v.hint && <p className="text-[11px] text-white/40">{v.hint}</p>}
                      {v.links.length > 0 && (
                        <div className="flex gap-2 mt-1 flex-wrap">
                          {v.links.map(l => (
                            <a key={l.href + l.label} href={l.href} className="text-[11px] text-[#6cc7d4] hover:text-[#9adfe8] hover:underline">{l.label} →</a>
                          ))}
                        </div>
                      )}
                    </div>
                    <Badge tone="dim">{TYPE_LABEL[o.content_type] || o.content_type}</Badge>
                  </div>
                );
              })}
              {!(open.objectives || []).length && <p className="text-white/40 text-sm italic">No structured objectives.</p>}
            </div>

            {/* Rewards */}
            <h3 className="text-[#e6c65a] font-bold text-sm uppercase tracking-wider mb-2">Rewards</h3>
            <div className="flex flex-wrap gap-2 mb-5">
              {rewardEntries(open).map((e, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-white/80">
                  {e.icon_url && <img src={e.icon_url} alt="" className="w-5 h-5 object-contain" />}
                  {rewardName(e)}
                  {rewardLinks(e).map(l => (
                    <a key={l.href} href={l.href} className="text-[#6cc7d4] hover:underline">{l.label}</a>
                  ))}
                </span>
              ))}
              {!rewardEntries(open).length && <span className="text-white/40 text-sm italic">No listed rewards.</span>}
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => mutate(l => toggleQuestDone(l, open.id))}
                className={`px-4 py-2 rounded-lg text-sm font-bold border transition-colors ${log[open.id]?.d ? 'bg-green-500/20 border-green-400/60 text-green-300' : 'bg-white/10 border-white/25 text-white hover:bg-white/20'}`}>
                {log[open.id]?.d ? '✓ Quest complete' : 'Mark quest complete'}
              </button>
              <span className="text-white/40 text-xs">Progress syncs to your account when signed in.</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
