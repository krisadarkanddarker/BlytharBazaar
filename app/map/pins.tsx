'use client';
// Account pins for the Dungeon Map. Pins live on the shared account
// (blytharbazaar.com/rooms) and are grouped into categories. The owner of a
// category can invite friends with view or edit rights, change those rights,
// and remove anyone; invited friends join or decline from this panel.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getMe, MeUser } from '../lib/account';

export type PinRole = 'owner' | 'edit' | 'view' | 'invited';
export type PinMember = { id: string; name: string | null; canEdit: boolean; status: 'invited' | 'joined' };
export type PinCategory = {
  id: string; name: string; color: string; role: PinRole; pinCount: number;
  owner: { id: string; name: string | null }; members?: PinMember[];
};
export type Pin = { id: string; categoryId: string; map: string; floor: number; room: string; fx: number; fy: number; note: string; by: string | null; mine: boolean };
type Friend = { id: string; name: string | null };

const API = '/rooms/api';
const HIDE_KEY = 'bb-map-pin-hidden';

async function call<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(API + path, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let d: any = null;
  try { d = await r.json(); } catch { /* ignore */ }
  if (!r.ok) throw new Error(d?.error || `Request failed (${r.status})`);
  return d as T;
}

export const canEditCat = (c?: PinCategory) => !!c && (c.role === 'owner' || c.role === 'edit');

export function usePins(mapKey: string) {
  const [me, setMe] = useState<MeUser | null | undefined>(undefined);
  const [cats, setCats] = useState<PinCategory[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [pins, setPins] = useState<Pin[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  useEffect(() => { getMe().then(setMe); }, []);
  useEffect(() => {
    try { setHidden(new Set(JSON.parse(localStorage.getItem(HIDE_KEY) || '[]'))); } catch { /* ignore */ }
  }, []);

  const loadCats = useCallback(async () => {
    const d = await call<{ categories: PinCategory[]; colors: string[] }>('/pins/categories');
    setCats(d.categories); setColors(d.colors);
  }, []);
  const loadPins = useCallback(async () => {
    if (!mapKey) return;
    const d = await call<{ pins: Pin[] }>(`/pins?map=${encodeURIComponent(mapKey)}`);
    setPins(d.pins);
  }, [mapKey]);

  useEffect(() => {
    if (!me) return;
    loadCats().catch(e => setError(e.message));
  }, [me, loadCats]);
  useEffect(() => {
    if (!me) return;
    loadPins().catch(e => setError(e.message));
  }, [me, loadPins]);

  // Run an action, then refresh; errors show in the panel.
  const run = useCallback(async (fn: () => Promise<unknown>, refresh: 'cats' | 'pins' | 'both' = 'both') => {
    setError(null);
    try {
      await fn();
      await Promise.all([refresh !== 'pins' ? loadCats() : null, refresh !== 'cats' ? loadPins() : null]);
      return true;
    } catch (e: any) { setError(e?.message || 'Something went wrong.'); return false; }
  }, [loadCats, loadPins]);

  const toggleHidden = (id: string) => setHidden(prev => {
    const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id);
    try { localStorage.setItem(HIDE_KEY, JSON.stringify([...n])); } catch { /* ignore */ }
    return n;
  });

  const catById = useMemo(() => new Map(cats.map(c => [c.id, c])), [cats]);
  const visiblePins = useMemo(
    () => pins.filter(p => catById.has(p.categoryId) && catById.get(p.categoryId)!.role !== 'invited' && !hidden.has(p.categoryId)),
    [pins, catById, hidden],
  );

  return { me, cats, colors, pins, visiblePins, catById, error, setError, hidden, toggleHidden, run, call, setPins };
}

export type PinsState = ReturnType<typeof usePins>;

export function PinIcon({ color, size = 20, ring }: { color: string; size?: number; ring?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.8))', display: 'block' }}>
      <path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z" fill={color} stroke={ring ? '#fff' : '#000'} strokeWidth={ring ? 2 : 1.2} />
      <circle cx="12" cy="9" r="2.6" fill="#fff" />
    </svg>
  );
}

const btn = 'px-2 py-1 rounded-md border border-white/15 text-[11px] text-[#f3ecd0] hover:bg-white/10 disabled:opacity-40';
const roleLabel: Record<PinRole, string> = { owner: 'Yours', edit: 'Can edit', view: 'View only', invited: 'Invited' };

export function PinsPanel(props: {
  st: PinsState;
  floorPins: Pin[];
  roomName: (id: string) => string;
  pinMode: boolean;
  setPinMode: (v: boolean) => void;
  activeCat: string;
  setActiveCat: (id: string) => void;
  editPin: string | null;
  setEditPin: (id: string | null) => void;
  goToPin: (p: Pin) => void;
}) {
  const { st, floorPins, roomName, pinMode, setPinMode, activeCat, setActiveCat, editPin, setEditPin, goToPin } = props;
  const { me, cats, colors, catById, error, hidden, toggleHidden, run, call } = st;
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('');
  const [shareOpen, setShareOpen] = useState<string | null>(null);
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const editable = cats.filter(canEditCat);
  // Keep the "add to" category valid as categories change.
  useEffect(() => {
    if (!editable.some(c => c.id === activeCat)) setActiveCat(editable[0]?.id || '');
  }, [editable, activeCat, setActiveCat]);
  useEffect(() => { if (!newColor && colors.length) setNewColor(colors[0]); }, [colors, newColor]);

  const openShare = async (id: string) => {
    setShareOpen(shareOpen === id ? null : id);
    if (friends === null) {
      try {
        const d = await call<{ friends: Friend[] }>('/friends');
        setFriends((d.friends || []).map(f => ({ id: f.id, name: f.name })));
      } catch { setFriends([]); }
    }
  };

  if (me === undefined) return <Box><p className="text-white/45 text-xs">Loading pins…</p></Box>;
  if (!me) {
    return (
      <Box>
        <Title>My pins</Title>
        <p className="text-white/60 text-xs mb-2">Sign in to drop pins on the map, sort them into categories and share them with friends.</p>
        <a href="/rooms/account" className="inline-block px-3 py-1.5 rounded-lg border border-[#e6c65a]/60 text-[#e6c65a] text-xs hover:bg-[#e6c65a]/10">Sign in</a>
      </Box>
    );
  }

  const invites = cats.filter(c => c.role === 'invited');
  const active = cats.filter(c => c.role !== 'invited');

  return (
    <Box>
      <div className="flex items-center justify-between gap-2 mb-2">
        <Title>My pins <span className="text-white/45 font-normal">{floorPins.length} on this floor</span></Title>
        <button
          onClick={() => setPinMode(!pinMode)}
          disabled={!editable.length}
          aria-pressed={pinMode}
          className={`px-2.5 py-1 rounded-lg border text-xs disabled:opacity-40 ${pinMode ? 'border-[#e6c65a] bg-[#e6c65a]/15 text-[#e6c65a]' : 'border-white/15 text-[#f3ecd0] hover:bg-white/10'}`}
        >
          {pinMode ? 'Done adding' : 'Add pins'}
        </button>
      </div>
      {pinMode && (
        <label className="flex items-center gap-2 mb-2 text-xs text-white/60">
          <span className="shrink-0">Tap the map to drop a pin in</span>
          <select value={activeCat} onChange={e => setActiveCat(e.target.value)} className="flex-1 min-w-0 bg-black/40 border border-white/15 rounded-md px-1.5 py-1 text-[#f3ecd0]">
            {editable.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}
      {error && <p className="text-red-300 text-xs mb-2" role="alert">{error}</p>}

      {invites.length > 0 && (
        <div className="mb-2 space-y-1.5">
          {invites.map(c => (
            <div key={c.id} className="rounded-md bg-[#e6c65a]/10 border border-[#e6c65a]/30 px-2 py-1.5 text-xs">
              <p className="text-[#f3ecd0] mb-1">{c.owner.name || 'A friend'} invited you to <b>{c.name}</b>.</p>
              <div className="flex gap-1.5">
                <button className={btn} onClick={() => run(() => call(`/pins/categories/${c.id}/join`, 'POST'))}>Join</button>
                <button className={btn} onClick={() => run(() => call(`/pins/categories/${c.id}/members/${me.id}`, 'DELETE'), 'cats')}>Decline</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* categories */}
      <ul className="space-y-1 mb-2">
        {active.map(c => (
          <li key={c.id} className="text-xs">
            <div className="flex items-center gap-2">
              <input type="checkbox" checked={!hidden.has(c.id)} onChange={() => toggleHidden(c.id)} aria-label={`Show ${c.name}`} className="accent-[#e6c65a]" />
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: c.color }} />
              <span className="flex-1 min-w-0 truncate text-[#f3ecd0]">{c.name}</span>
              <span className="text-white/40 shrink-0">{c.role === 'owner' ? `${c.pinCount}` : `${roleLabel[c.role]} · ${c.owner.name || 'friend'}`}</span>
              {c.role === 'owner' ? (
                <button className={btn} onClick={() => openShare(c.id)} aria-expanded={shareOpen === c.id}>Share</button>
              ) : (
                <button className={btn} onClick={() => run(() => call(`/pins/categories/${c.id}/members/${me.id}`, 'DELETE'))}>Leave</button>
              )}
            </div>
            {shareOpen === c.id && c.role === 'owner' && (
              <SharePanel cat={c} friends={friends} st={st} onDeleted={() => setShareOpen(null)} />
            )}
          </li>
        ))}
      </ul>

      {/* new category */}
      <form
        className="flex items-center gap-1.5 mb-3"
        onSubmit={async e => { e.preventDefault(); if (await run(() => call('/pins/categories', 'POST', { name: newName, color: newColor }), 'cats')) setNewName(''); }}
      >
        <input value={newName} onChange={e => setNewName(e.target.value)} maxLength={40} placeholder="New category, e.g. Loot route"
          className="flex-1 min-w-0 bg-black/40 border border-white/15 rounded-md px-2 py-1 text-xs text-[#f3ecd0] placeholder:text-white/30" />
        <span className="flex gap-0.5">
          {colors.slice(0, 5).map(col => (
            <button type="button" key={col} onClick={() => setNewColor(col)} aria-label={`Colour ${col}`} aria-pressed={newColor === col}
              className={`w-5 h-5 rounded-full border-2 ${newColor === col ? 'border-white' : 'border-transparent'}`} style={{ background: col }} />
          ))}
        </span>
        <button type="submit" className={btn} disabled={!newName.trim()}>Add</button>
      </form>

      {/* pins on this floor */}
      {floorPins.length === 0 ? (
        <p className="text-white/45 text-xs">{active.length ? 'No pins on this floor yet.' : 'Make a category first, then add pins.'}</p>
      ) : (
        <ul className="space-y-1 max-h-64 overflow-auto">
          {floorPins.map(p => {
            const c = catById.get(p.categoryId);
            const can = canEditCat(c);
            const note = notes[p.id] ?? p.note;
            return (
              <li key={p.id} className={`flex items-center gap-2 rounded-md px-1.5 py-1 ${editPin === p.id ? 'bg-white/10' : ''}`}>
                <button onClick={() => goToPin(p)} aria-label="Show this pin on the map" className="shrink-0"><PinIcon color={c?.color || '#999'} size={18} /></button>
                <div className="flex-1 min-w-0">
                  {can ? (
                    <input
                      value={note}
                      maxLength={120}
                      onChange={e => setNotes(n => ({ ...n, [p.id]: e.target.value }))}
                      onFocus={() => setEditPin(p.id)}
                      onBlur={() => { if (note !== p.note) run(() => call(`/pins/${p.id}`, 'PATCH', { note }), 'pins').then(() => setNotes(n => { const m = { ...n }; delete m[p.id]; return m; })); }}
                      placeholder="Add a note"
                      className="w-full bg-transparent border-b border-white/10 focus:border-[#e6c65a]/60 outline-none text-[#f3ecd0] text-xs py-0.5 placeholder:text-white/30"
                    />
                  ) : (
                    <span className="block text-xs text-[#f3ecd0] truncate">{p.note || 'Pin'}</span>
                  )}
                  <span className="block text-[10px] text-white/45 truncate">{roomName(p.room)} · {c?.name}{p.by && !p.mine ? ` · ${p.by}` : ''}</span>
                </div>
                {can && <button onClick={() => run(() => call(`/pins/${p.id}`, 'DELETE'))} className="shrink-0 text-white/45 hover:text-red-400 text-[11px] px-1">Delete</button>}
              </li>
            );
          })}
        </ul>
      )}
    </Box>
  );
}

function SharePanel({ cat, friends, st, onDeleted }: { cat: PinCategory; friends: Friend[] | null; st: PinsState; onDeleted: () => void }) {
  const { run, call } = st;
  const [pick, setPick] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const members = cat.members || [];
  const inviteable = (friends || []).filter(f => !members.some(m => m.id === f.id));
  return (
    <div className="mt-1.5 ml-5 rounded-md border border-white/10 bg-black/30 p-2 space-y-2">
      {members.length > 0 ? (
        <ul className="space-y-1">
          {members.map(m => (
            <li key={m.id} className="flex items-center gap-1.5">
              <span className="flex-1 min-w-0 truncate text-[#f3ecd0]">{m.name || 'Player'}{m.status === 'invited' && <span className="text-white/40"> (invited)</span>}</span>
              <select
                value={m.canEdit ? 'edit' : 'view'}
                onChange={e => run(() => call(`/pins/categories/${cat.id}/members/${m.id}`, 'PATCH', { canEdit: e.target.value === 'edit' }), 'cats')}
                aria-label={`What ${m.name || 'this player'} can do`}
                className="bg-black/40 border border-white/15 rounded-md px-1 py-0.5 text-[11px] text-[#f3ecd0]"
              >
                <option value="view">View only</option>
                <option value="edit">Can edit</option>
              </select>
              <button className={btn} onClick={() => run(() => call(`/pins/categories/${cat.id}/members/${m.id}`, 'DELETE'), 'cats')}>Remove</button>
            </li>
          ))}
        </ul>
      ) : <p className="text-white/45">Nobody else can see this category yet.</p>}
      {friends === null ? (
        <p className="text-white/45">Loading friends…</p>
      ) : inviteable.length === 0 ? (
        <p className="text-white/45">{friends.length ? 'All your friends are in this category.' : <>Add friends on the <a className="underline" href="/rooms/friends">Friends page</a> to share pins.</>}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <select value={pick} onChange={e => setPick(e.target.value)} aria-label="Friend to invite" className="flex-1 min-w-[8rem] bg-black/40 border border-white/15 rounded-md px-1 py-1 text-[11px] text-[#f3ecd0]">
            <option value="">Invite a friend…</option>
            {inviteable.map(f => <option key={f.id} value={f.id}>{f.name || 'Player'}</option>)}
          </select>
          <select value={canEdit ? 'edit' : 'view'} onChange={e => setCanEdit(e.target.value === 'edit')} aria-label="What they can do" className="bg-black/40 border border-white/15 rounded-md px-1 py-1 text-[11px] text-[#f3ecd0]">
            <option value="view">View only</option>
            <option value="edit">Can edit</option>
          </select>
          <button className={btn} disabled={!pick} onClick={async () => { if (await run(() => call(`/pins/categories/${cat.id}/members`, 'POST', { userId: pick, canEdit }), 'cats')) setPick(''); }}>Invite</button>
        </div>
      )}
      <button
        className="text-[11px] text-red-300/80 hover:text-red-300 underline"
        onClick={() => { if (window.confirm(`Delete "${cat.name}" and all ${cat.pinCount} of its pins? Friends in it lose them too.`)) run(() => call(`/pins/categories/${cat.id}`, 'DELETE')).then(ok => ok && onDeleted()); }}
      >
        Delete category
      </button>
    </div>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return <div className="bb-panel rounded-xl border border-[#e6c65a]/25 p-2.5 mb-3 text-sm">{children}</div>;
}
function Title({ children }: { children: React.ReactNode }) {
  return <span className="text-[#f3ecd0] font-semibold">{children}</span>;
}
