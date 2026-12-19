'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Header from '../components/Header';
import Loader from '../components/Loader';
import { useEscape } from '../lib/useEscape';
import LoadError from '../components/LoadError';
import {
  loadQuests, syncQuestLog, loadQuestLog, saveQuestLog,
  objectiveView, rewardEntries, rewardName, rewardLinks,
  toggleObjective, questProgress,
  allDungeons, dungeonInfo, type Quest, type QuestProgress,
  loadMerchants, questMerchantId, merchantName, OTHER_MERCHANT, type Merchant,
  isDaily, isWeekly, isHiddenQuest,
  buildQuestGraph, prereqChain, dependents, questState, unlockOrder,
  completeWithPrereqs, uncompleteWithDependents, type QuestState,
} from '../lib/quests';

const serif = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";

const TYPE_LABEL: Record<string, string> = {
  explore: 'Explore', fetch: 'Fetch', use_item: 'Use item',
  kill: 'Kill', props: 'Interact', survive: 'Survive',
};

const ROMAN_TABLE: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
function roman(n: number) {
  if (n <= 0) return String(n);
  let s = '';
  for (const [v, r] of ROMAN_TABLE) while (n >= v) { s += r; n -= v; }
  return s;
}

function Badge({ children, tone = 'gold' }: { children: React.ReactNode; tone?: 'gold' | 'green' | 'red' | 'blue' | 'dim' }) {
  const cls = {
    gold: 'bg-[#e6c65a]/15 text-[#e8c35a] border-[#e6c65a]/40',
    green: 'bg-green-500/15 text-green-300 border-green-500/40',
    red: 'bg-red-500/15 text-red-300 border-red-500/40',
    blue: 'bg-[#8f9cf5]/15 text-[#b9c2ff] border-[#8f9cf5]/40',
    dim: 'bg-white/5 text-white/60 border-white/20',
  }[tone];
  return <span className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${cls}`}>{children}</span>;
}

const STATE_LABEL: Record<QuestState, string> = { done: 'Done', available: 'Available', locked: 'Locked' };

function StateIcon({ state, size = 'md' }: { state: QuestState; size?: 'sm' | 'md' }) {
  const dim = size === 'sm' ? 'w-5 h-5 text-[11px]' : 'w-7 h-7 text-sm';
  const cls = {
    done: 'bg-green-500/20 border-green-400/60 text-green-300',
    available: 'bg-[#e6c65a]/15 border-[#e6c65a]/60 text-[#e8c35a]',
    locked: 'bg-white/5 border-white/20 text-white/40',
  }[state];
  return (
    <span aria-label={STATE_LABEL[state]} title={STATE_LABEL[state]}
      className={`${dim} shrink-0 rounded-full border flex items-center justify-center font-bold leading-none ${cls}`}>
      {state === 'done' ? '✓' : state === 'available' ? '!' : (
        <svg viewBox="0 0 16 16" className="w-[55%] h-[55%]" fill="currentColor" aria-hidden="true"><path d="M5 7V5a3 3 0 0 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5Zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2Z" /></svg>
      )}
    </span>
  );
}

function MerchantIcon({ m, size = 24 }: { m?: Merchant; size?: number }) {
  if (!m?.icon_url) return <span className="rounded-full bg-white/10 shrink-0 inline-block" style={{ width: size, height: size }} />;
  return <img src={m.icon_url} alt="" className="object-contain shrink-0" style={{ width: size, height: size }} />;
}

export default function QuestsPage() {
  const [quests, setQuests] = useState<Quest[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [log, setLog] = useState<QuestProgress>({});
  const [tab, setTab] = useState<'quests' | 'dailies' | 'progress'>('progress');
  const [q, setQ] = useState('');
  const [dungeon, setDungeon] = useState('');
  const [otype, setOtype] = useState('');
  const [open, setOpen] = useState<Quest | null>(null);
  useEscape(!!open, () => setOpen(null));
  const [showDone, setShowDone] = useState(false);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [merchant, setMerchant] = useState('');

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
    loadMerchants().then(list => { if (!cancelled) setMerchants(list); });
    return () => { cancelled = true; };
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

  const graph = useMemo(() => buildQuestGraph(quests || []), [quests]);

  // quest id -> merchant id
  const questMerchant = useMemo(() => {
    const m = new Map<string, string>();
    for (const quest of quests || []) m.set(quest.id, questMerchantId(quest, merchants));
    return m;
  }, [quests, merchants]);

  // Merchants that give quests, in the game's merchant order.
  const merchantList = useMemo(() => {
    const count = new Map<string, { quests: number; dailies: number; done: number }>();
    for (const quest of quests || []) {
      const id = questMerchant.get(quest.id) || OTHER_MERCHANT;
      if (isHiddenQuest(quest, merchants)) continue;
      const c = count.get(id) || { quests: 0, dailies: 0, done: 0 };
      if (isDaily(quest) || isWeekly(quest)) c.dailies++; else { c.quests++; if (log[quest.id]?.d) c.done++; }
      count.set(id, c);
    }
    const orderOf = (id: string) => id === OTHER_MERCHANT ? 1e9 : (merchants.find(m => m.id === id)?.display_order ?? 1e8);
    return [...count.entries()]
      .map(([id, c]) => ({ id, name: merchantName(id, merchants), m: merchants.find(x => x.id === id), ...c }))
      .sort((a, b) => orderOf(a.id) - orderOf(b.id) || a.name.localeCompare(b.name));
  }, [quests, questMerchant, merchants, log]);

  const mName = (id: string | undefined) => merchantName(id || OTHER_MERCHANT, merchants);
  const mOf = (q: Quest) => questMerchant.get(q.id) || OTHER_MERCHANT;
  const stateOf = (q: Quest) => questState(graph, log, q.id);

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
      if (isHiddenQuest(quest, merchants)) return false;
      if (tab === 'dailies' && !isDaily(quest) && !isWeekly(quest)) return false;
      if (tab === 'quests' && (isDaily(quest) || isWeekly(quest))) return false;
      if (!showDone && log[quest.id]?.d) return false;
      if (merchant && mOf(quest) !== merchant) return false;
      if (dungeon && !(quest.objectives || []).some(o => (o.dungeon_tags || []).includes(dungeon))) return false;
      if (otype && !(quest.objectives || []).some(o => o.content_type === otype)) return false;
      if (term) {
        const hay = `${quest.title} ${quest.description} ${mName(mOf(quest))} ${(quest.objectives || []).map(o => objectiveView(o).text).join(' ')}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quests, q, dungeon, otype, tab, log, showDone, merchant, questMerchant, merchants]);

  // Group by merchant (game order); inside a merchant, quests follow their unlock path.
  const groups = useMemo(() => {
    const map = new Map<string, Quest[]>();
    for (const quest of filtered) {
      const key = mOf(quest);
      const l = map.get(key) || [];
      l.push(quest);
      map.set(key, l);
    }
    return merchantList
      .filter(m => map.has(m.id))
      .map(m => ({ id: m.id, title: m.name, m: m.m, quests: unlockOrder(graph, map.get(m.id)!) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, merchantList, graph]);

  // My Progress: story quests only (dailies reset and sit in their own tab).
  const progressQuests = useMemo(
    () => (quests || []).filter(qs => !isDaily(qs) && !isWeekly(qs) && !isHiddenQuest(qs, merchants) && (!merchant || mOf(qs) === merchant)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quests, merchant, questMerchant],
  );
  const upNext = useMemo(
    () => unlockOrder(graph, progressQuests.filter(qs => stateOf(qs) === 'available')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [progressQuests, graph, log],
  );
  const chain = useMemo(() => merchant ? unlockOrder(graph, progressQuests) : [], [merchant, progressQuests, graph]);
  // Every merchant's ordered storyline — drives the "Chapter N — title" cards.
  const merchantChains = useMemo(() => {
    const m = new Map<string, Quest[]>();
    for (const mc of merchantList) {
      const qs = (quests || []).filter(x => !isDaily(x) && !isWeekly(x) && !isHiddenQuest(x, merchants) && mOf(x) === mc.id);
      if (qs.length) m.set(mc.id, unlockOrder(graph, qs));
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quests, merchants, merchantList, graph]);
  const currentId = chain.find(x => stateOf(x) === 'available')?.id;

  const markComplete = (quest: Quest) => {
    const before = prereqChain(graph, quest.id).filter(x => !log[x.id]?.d);
    if (before.length && !window.confirm(`This also marks ${before.length} earlier quest${before.length === 1 ? '' : 's'} in its unlock path complete. Go ahead?`)) return;
    mutate(l => completeWithPrereqs(l, graph, quest.id));
  };
  const unmarkComplete = (quest: Quest) => {
    const after = dependents(graph, quest.id).filter(id => log[id]?.d);
    if (after.length && !window.confirm(`${after.length} later quest${after.length === 1 ? '' : 's'} need this one and will be unmarked too. Go ahead?`)) return;
    mutate(l => uncompleteWithDependents(l, graph, quest.id));
  };

  const doneCount = useMemo(() => quests?.filter(qt => log[qt.id]?.d && !isHiddenQuest(qt, merchants)).length || 0, [quests, log, merchants]);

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
            Every quest, objective and reward, in the order they unlock{quests ? ` · ${doneCount} done` : ''}
          </p>
        </header>

        {/* Tabs */}
        <div className="flex items-center gap-1 mb-4 justify-center">
          {([['progress', 'My Progress'], ['quests', 'Quests'], ['dailies', 'Dailies & Weeklies']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${tab === k ? 'bg-[#e6c65a]/15 text-[#e8c35a] border border-[#e6c65a]/40' : 'text-white/60 border border-transparent hover:text-white/90'}`}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'progress' && quests && (
          <div className="flex flex-wrap items-center gap-2 mb-5 justify-center">
            <select aria-label="Merchant" value={merchant} onChange={e => setMerchant(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 bg-[#14181f] border border-white/15 rounded-lg text-sm text-white/85 focus:outline-none">
              <option value="">All merchants</option>
              {merchantList.filter(m => m.quests > 0).map(m => <option key={m.id} value={m.id}>{m.name} ({m.done}/{m.quests})</option>)}
            </select>
          </div>
        )}

        {tab !== 'progress' && (
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <input
              value={q} onChange={e => setQ(e.target.value)}
              placeholder="Search quests or objectives..."
              className="flex-1 min-w-[200px] px-3 py-2 bg-white/5 border border-white/15 rounded-lg text-sm text-white placeholder-white/35 focus:outline-none focus:border-[#e6c65a]/50"
            />
            <select aria-label="Merchant" value={merchant} onChange={e => setMerchant(e.target.value)}
              className="px-3 py-2 bg-[#14181f] border border-white/15 rounded-lg text-sm text-white/85 focus:outline-none max-w-full">
              <option value="">All merchants</option>
              {merchantList.filter(m => (tab === 'dailies' ? m.dailies : m.quests) > 0).map(m => (
                <option key={m.id} value={m.id}>{m.name} ({tab === 'dailies' ? m.dailies : m.quests})</option>
              ))}
            </select>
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

        {/* Quest list grouped by merchant, in unlock order */}
        {quests && tab !== 'progress' && (
          groups.length === 0 ? (
            <div className="bb-panel rounded-xl p-10 text-center text-white/50 italic">No quests match those filters.</div>
          ) : (
            groups.map(g => (
              <section key={g.id} className="mb-8">
                <h2 className="flex items-center gap-2 text-[#e6c65a] font-bold text-lg mb-3 pl-3 border-l-4 border-[#e6c65a]/60" style={{ fontFamily: serif }}>
                  <MerchantIcon m={g.m} size={26} />
                  {g.title}
                </h2>
                <div className="grid sm:grid-cols-2 gap-3">
                  {g.quests.map(quest => {
                    const p = questProgress(quest, log);
                    const st = log[quest.id];
                    const state = stateOf(quest);
                    const req = graph.prereq.get(quest.id);
                    const reqQ = req ? graph.byId.get(req) : undefined;
                    const trackedQ = !!st && (st.d || Object.keys(st.o || {}).length > 0);
                    return (
                      <button key={quest.id} onClick={() => setOpen(quest)}
                        className={`bb-panel rounded-xl p-4 text-left hover:border-[#e6c65a]/40 transition-colors group ${state === 'locked' ? 'opacity-70' : ''}`}>
                        <div className="flex items-start gap-3">
                          {quest.icon_url
                            ? <img src={quest.icon_url} alt="" loading="lazy" className="w-10 h-10 object-contain shrink-0 mt-0.5" />
                            : <div className="w-10 h-10 rounded bg-white/5 shrink-0 mt-0.5" />}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className={`font-bold text-[#f3ecd0] group-hover:text-[#e8c35a] transition-colors ${st?.d ? 'line-through opacity-60' : ''}`}>{quest.title}</p>
                              {isDaily(quest) && <Badge tone="green">Daily</Badge>}
                              {isWeekly(quest) && <Badge tone="blue">Weekly</Badge>}
                              {quest.is_repeatable && !isDaily(quest) && !isWeekly(quest) && <Badge tone="dim">Repeatable</Badge>}
                              {quest.is_new && <Badge tone="red">New</Badge>}
                              {quest.is_changed && !quest.is_new && <Badge tone="gold">Changed</Badge>}
                            </div>
                            <p className="text-white/55 text-xs mt-1 line-clamp-2">{quest.description}</p>
                            {reqQ && (
                              <p className="text-[11px] mt-1.5 text-white/45">
                                <span className={state === 'locked' ? 'text-white/60' : ''}>{state === 'locked' ? 'Unlocks after' : 'After'}: </span>
                                <span className={state === 'locked' ? 'text-[#d4b45f]' : ''}>{reqQ.title}</span>
                                {mOf(reqQ) !== mOf(quest) && <span> ({mName(mOf(reqQ))})</span>}
                              </p>
                            )}
                            <div className="flex items-center gap-2 mt-2">
                              <StateIcon state={state} size="sm" />
                              <span className="text-white/40 text-[11px]">{STATE_LABEL[state]} · {(quest.objectives || []).length} objective{(quest.objectives || []).length === 1 ? '' : 's'}</span>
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

        {/* My Progress: unlock paths */}
        {quests && tab === 'progress' && (
          <div className="space-y-5">
            <div className="bb-panel rounded-xl p-4 sm:p-5">
              <h2 className="text-[#e6c65a] font-bold text-sm uppercase tracking-wider mb-1" style={{ fontFamily: serif }}>Chapters in reach</h2>
              <p className="text-white/45 text-xs mb-3">
                Quests you can take now — their earlier chapters are marked complete. Mark one done to turn the page.
              </p>
              {upNext.length === 0 ? (
                <p className="text-white/50 italic text-sm py-2">Nothing available{merchant ? ` from ${mName(merchant)}` : ''}. Every quest here is done or still locked.</p>
              ) : (
                <div className="grid sm:grid-cols-2 gap-2">
                  {upNext.slice(0, merchant ? upNext.length : 12).map(quest => {
                    const p = questProgress(quest, log);
                    return (
                      <button key={quest.id} onClick={() => setOpen(quest)}
                        className="flex items-center gap-3 rounded-lg border border-[#e6c65a]/25 bg-[#e6c65a]/[0.04] px-3 py-2.5 text-left hover:border-[#e6c65a]/50 transition-colors min-w-0">
                        <StateIcon state="available" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-[#f3ecd0] truncate">{quest.title}</p>
                          <p className="text-[11px] text-white/45 truncate">{mName(mOf(quest))}{p.done > 0 ? ` · ${p.done}/${p.total} objectives` : ''}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {!merchant && upNext.length > 12 && (
                <p className="text-white/40 text-xs mt-2">Showing 12 of {upNext.length}. Pick a merchant to see all of theirs.</p>
              )}
            </div>

            {!merchant ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {merchantList.filter(m => m.quests > 0).map(m => {
                  const ch = merchantChains.get(m.id) || [];
                  const cur = ch.find(x => stateOf(x) === 'available');
                  const curIdx = cur ? ch.indexOf(cur) : -1;
                  return (
                    <button key={m.id} onClick={() => setMerchant(m.id)}
                      className="bb-panel rounded-xl p-4 text-left hover:border-[#e6c65a]/40 transition-colors relative overflow-hidden">
                      {m.done === m.quests && (
                        <span aria-hidden="true" className="absolute -right-2 -bottom-3 text-6xl text-green-400/10 select-none">✓</span>
                      )}
                      <div className="flex items-center gap-3">
                        <MerchantIcon m={m.m} size={36} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="font-bold text-[#f3ecd0] truncate" style={{ fontFamily: serif }}>{m.name}</p>
                            <span className={`text-[9px] font-extrabold uppercase tracking-[0.15em] shrink-0 ${m.done === m.quests ? 'text-green-300/70' : 'text-white/35'}`}>
                              {m.done === m.quests ? 'Complete' : `Ch. ${roman((curIdx >= 0 ? curIdx : m.done) + 1)}/${roman(m.quests)}`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="h-1.5 flex-1 rounded bg-white/10 overflow-hidden">
                              <span className={`block h-full ${m.done === m.quests ? 'bg-green-400' : 'bg-[#e6c65a]'}`} style={{ width: `${(m.done / m.quests) * 100}%` }} />
                            </span>
                            <span className="text-xs text-white/60 tabular-nums">{m.done}/{m.quests}</span>
                          </div>
                        </div>
                      </div>
                      <p className="text-[11px] mt-2 truncate">
                        {m.done === m.quests
                          ? <span className="text-green-300/80 italic" style={{ fontFamily: serif }}>Tale complete</span>
                          : cur
                            ? <span className="text-white/45">Chapter {roman(curIdx + 1)} — <span className="text-[#d4b45f] italic" style={{ fontFamily: serif }}>{cur.title}</span></span>
                            : <span className="text-white/45">Sealed — finishes another merchant's tale first</span>}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="bb-panel rounded-xl p-4 sm:p-5">
                <div className="flex items-center gap-3 mb-4">
                  <MerchantIcon m={merchants.find(x => x.id === merchant)} size={36} />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif }}>{mName(merchant)}</h2>
                    <p className="text-xs text-white/50">
                      {chain.filter(x => log[x.id]?.d).length} of {chain.length} chapters complete
                      {currentId ? ` · on Chapter ${roman(chain.findIndex(x => x.id === currentId) + 1)}` : ''}
                    </p>
                  </div>
                  <button onClick={() => setMerchant('')} className="text-xs text-[#6cc7d4] hover:underline shrink-0">All merchants</button>
                </div>
                {chain.length === 0 ? (
                  <p className="text-white/50 italic text-sm">This merchant has no story quests.</p>
                ) : (
                  <ol className="relative">
                    {chain.map((quest, i) => {
                      const state = stateOf(quest);
                      const p = questProgress(quest, log);
                      const req = graph.prereq.get(quest.id);
                      const reqQ = req ? graph.byId.get(req) : undefined;
                      const outside = reqQ && mOf(reqQ) !== merchant;
                      const prevInList = i > 0 && chain[i - 1].id === req;
                      const isCurrent = quest.id === currentId;
                      return (
                        <li key={quest.id} className="relative flex gap-3 pb-4 last:pb-0">
                          {i < chain.length - 1 && <span aria-hidden="true" className={`absolute left-[13px] top-9 -bottom-1 w-0.5 ${state === 'done' ? 'bg-green-400/40' : 'bg-white/10'}`} />}
                          <div className="pt-1.5"><StateIcon state={state} /></div>
                          <button onClick={() => setOpen(quest)}
                            className={`min-w-0 flex-1 rounded-lg border px-3.5 py-2.5 text-left transition-colors hover:border-[#e6c65a]/40 ${
                              isCurrent ? 'border-[#e6c65a]/60 bg-[#e6c65a]/[0.07] shadow-[0_0_18px_rgba(230,198,90,0.10)]'
                              : state === 'available' ? 'border-[#e6c65a]/25 bg-[#e6c65a]/[0.03]'
                              : 'border-white/10 bg-white/[0.03]'} ${state === 'locked' ? 'opacity-60' : ''}`}>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-[9px] font-extrabold uppercase tracking-[0.18em] ${isCurrent ? 'text-[#e8c35a]' : 'text-white/30'}`}>
                                Chapter {roman(i + 1)}
                              </span>
                              {isCurrent && (
                                <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border border-[#e6c65a]/50 bg-[#e6c65a]/15 text-[#f3dc8a]">Current chapter</span>
                              )}
                              {state === 'done' && <span className="text-[9px] font-extrabold uppercase tracking-wider text-green-300/60">Complete</span>}
                              {quest.is_repeatable && <Badge tone="dim">Repeatable</Badge>}
                            </div>
                            <p className={`text-[15px] font-bold text-[#f3ecd0] mt-0.5 ${state === 'done' ? 'line-through opacity-60' : ''}`} style={{ fontFamily: serif }}>{quest.title}</p>
                            {quest.description && (
                              <p className={`text-[12px] leading-snug mt-0.5 line-clamp-2 ${state === 'done' ? 'text-white/30' : 'text-white/45'} italic`}>{quest.description}</p>
                            )}
                            {(outside || (reqQ && !prevInList)) && (
                              <p className="text-[11px] text-white/45 mt-1">
                                Unlocks after: <span className="text-[#d4b45f]">{reqQ!.title}</span>{outside ? ` (${mName(mOf(reqQ!))})` : ''}
                              </p>
                            )}
                            {graph.missingPrereq.has(quest.id) && (
                              <p className="text-[11px] text-white/40 mt-0.5">Its earlier quest isn&apos;t in the quest list, so it shows as available.</p>
                            )}
                            {state !== 'done' && p.done > 0 && (
                              <span className="flex items-center gap-1.5 mt-1.5 max-w-[180px]">
                                <span className="h-1 flex-1 rounded bg-white/10 overflow-hidden">
                                  <span className="block h-full bg-[#e6c65a]" style={{ width: `${p.pct * 100}%` }} />
                                </span>
                                <span className="text-[10px] text-white/50 tabular-nums">{p.done}/{p.total}</span>
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quest detail modal */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={() => setOpen(null)}>
          <div className="bb-panel rounded-2xl max-w-[640px] w-full max-h-[85vh] overflow-y-auto p-6 relative" onClick={e => e.stopPropagation()}>
            <button onClick={() => setOpen(null)} aria-label="Close quest details" className="absolute top-4 right-4 text-white/40 hover:text-white text-2xl leading-none">×</button>
            <div className="flex items-start gap-4 mb-4">
              {open.icon_url && <img src={open.icon_url} alt="" className="w-14 h-14 object-contain shrink-0" />}
              <div>
                <h2 className="text-2xl font-bold text-[#f3ecd0]" style={{ fontFamily: serif }}>{open.title}</h2>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-white/50 text-xs">{mName(mOf(open))}</span>
                  <Badge tone={stateOf(open) === 'done' ? 'green' : stateOf(open) === 'available' ? 'gold' : 'dim'}>{STATE_LABEL[stateOf(open)]}</Badge>
                  {isDaily(open) && <Badge tone="green">Daily</Badge>}
                  {isWeekly(open) && <Badge tone="blue">Weekly</Badge>}
                  {open.is_repeatable && !isDaily(open) && !isWeekly(open) && <Badge tone="dim">Repeatable</Badge>}
                  {open.is_new && <Badge tone="red">New in {open.patch_name || 'latest patch'}</Badge>}
                  {open.is_changed && !open.is_new && <Badge tone="gold">Changed in {open.patch_name || 'latest patch'}</Badge>}
                </div>
              </div>
            </div>
            <p className="text-white/75 text-sm leading-relaxed mb-5">{open.description}</p>

            {/* Unlock path */}
            {(() => {
              const before = prereqChain(graph, open.id);
              const next = unlockOrder(graph, (graph.children.get(open.id) || []).map(id => graph.byId.get(id)!).filter(Boolean));
              const missing = graph.missingPrereq.get(open.id);
              if (!before.length && !next.length && !missing) return null;
              const step = (quest: Quest, here = false) => (
                <li key={quest.id} className="flex items-center gap-2 min-w-0">
                  <StateIcon state={stateOf(quest)} size="sm" />
                  {here ? (
                    <span className="text-sm font-bold text-[#e8c35a] truncate">{quest.title} <span className="text-white/40 font-normal">(this quest)</span></span>
                  ) : (
                    <button onClick={() => setOpen(quest)} className="text-sm text-white/80 hover:text-[#e8c35a] hover:underline text-left truncate">
                      {quest.title}
                    </button>
                  )}
                  {mOf(quest) !== mOf(open) && <span className="text-[11px] text-white/40 shrink-0">{mName(mOf(quest))}</span>}
                </li>
              );
              return (
                <>
                  <h3 className="text-[#e6c65a] font-bold text-sm uppercase tracking-wider mb-2">Unlock path</h3>
                  <ol className="space-y-1.5 mb-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5">
                    {before.map(x => step(x))}
                    {step(open, true)}
                  </ol>
                  {missing && <p className="text-[11px] text-white/40 -mt-1 mb-3">Needs a quest that isn&apos;t in the quest list ({missing.replace(/^id\.quest\./, '')}).</p>}
                  {next.length > 0 && (
                    <>
                      <p className="text-xs text-white/50 mb-1.5">Completing it unlocks:</p>
                      <ul className="space-y-1.5 mb-5 pl-1">{next.map(x => step(x))}</ul>
                    </>
                  )}
                  {!next.length && <div className="mb-5" />}
                </>
              );
            })()}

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
                  {e.icon_url && <img src={e.icon_url} alt="" loading="lazy" className="w-5 h-5 object-contain" />}
                  {rewardName(e)}
                  {rewardLinks(e).map(l => (
                    <a key={l.href} href={l.href} className="text-[#6cc7d4] hover:underline">{l.label}</a>
                  ))}
                </span>
              ))}
              {!rewardEntries(open).length && <span className="text-white/40 text-sm italic">No listed rewards.</span>}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => (log[open.id]?.d ? unmarkComplete(open) : markComplete(open))}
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
