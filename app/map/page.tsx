'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Header from '../components/Header';
import Loader from '../components/Loader';
import LoadError from '../components/LoadError';
import {
  CATEGORIES, Category, Marker, MapRow, LocationModule,
  toMarkers, defaultBounds, toPercent, extractLocations, groupMaps, modeLabel, modeOf,
  describeConstraints, baseMonster, prettyId, SpawnRow, tierMode,
} from '../lib/mapData';
import { CatIcon } from './icons';
import { PinDetails } from './details';
import { usePins, PinsPanel, PinIcon, Pin } from './pins';

// ---------- data helpers ----------

type ModuleRow = {
  id: string; name?: string; module_type?: string; floor?: number;
  size_x?: number; size_y?: number; is_edge_only?: boolean; has_image?: boolean; image_url?: string;
};
type FloorRow = {
  floor: number; module_type?: string; layout_size?: number;
  bosses?: { id: string; name?: string }[]; constraints?: Record<string, number> | null;
};
type MapDetail = MapRow & {
  floors?: FloorRow[]; modules?: ModuleRow[];
  counts?: { monsters?: number; bosses?: number; sub_bosses?: number; containers?: number };
};
type SearchRow = { type: string; id: string; name: string; subtitle?: string; icon_id?: string; icon_url?: string };
type Hit = { label: string; kind: string; all: LocationModule[] };

const HEADING = "Cinzel, 'Solmoe KimDaeGeon', Georgia, serif";
const CHECK_KEY = 'bb-map-checked';
const PIN_SIZE_KEY = 'bb-map-pin-size';
const PIN_SIZE_MIN = 0.5;
const PIN_SIZE_MAX = 1.5;
// Symbols shrink a little as you zoom in, but never below this many screen pixels
// (times the pin size slider), so they stay easy to click.
const PIN_MIN_PX = 12;
const pinFloor = (pinScale: number) => Math.max(8, PIN_MIN_PX * pinScale);

async function ddb(path: string): Promise<any> {
  const r = await fetch(`/api/ddb/${path}`);
  if (!r.ok) throw new Error(`DarkerDB returned ${r.status}`);
  return r.json();
}
const bodyOf = (j: any) => (j && typeof j === 'object' && 'body' in j ? j.body : j);
const rowsOf = (j: any): any[] => {
  const b = bodyOf(j);
  if (Array.isArray(b)) return b;
  if (b && Array.isArray(b.results)) return b.results;
  if (b && Array.isArray(b.rows)) return b.rows;
  return [];
};
// Follow cursor pagination (max 10 pages so a bad cursor can't loop forever).
async function ddbAll(path: string): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 10; i++) {
    const sep = path.includes('?') ? '&' : '?';
    const j = await ddb(cursor ? `${path}${sep}cursor=${encodeURIComponent(cursor)}` : path);
    out.push(...rowsOf(j));
    cursor = j?.pagination?.next || null;
    if (!cursor) break;
  }
  return out;
}

// "All" spawn sets: drop exact repeats that several sets share.
function dedupe(list: Marker[]): Marker[] {
  const seen = new Set<string>();
  return list.filter(m => {
    const k = `${m.category}|${m.name}|${Math.round(m.x)}|${Math.round(m.y)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
const spawnsPath = (id: string) => `v2/modules/${encodeURIComponent(id)}/spawns?limit=200`;

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 10;


function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

// One entry per item name inside a category, for the per-item show/hide lists.
const itemKey = (m: { category: Category; name: string }) => `${m.category}|${m.name}`;

const markerKey = (room: string, m: Marker) => `${room}|${m.variant}|${Math.round(m.x)}|${Math.round(m.y)}|${m.name}`;

function readParams() {
  if (typeof window === 'undefined') return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}

// ---------- page ----------

export default function MapPage() {
  const [maps, setMaps] = useState<MapRow[] | null>(null);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [mapId, setMapId] = useState<string>('');
  const [detail, setDetail] = useState<MapDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [floor, setFloor] = useState<number>(1);
  const [roomId, setRoomId] = useState<string>('');
  const [roomFilter, setRoomFilter] = useState('');
  const [spawns, setSpawns] = useState<SpawnRow[] | null>(null);
  const [spawnsError, setSpawnsError] = useState<string | null>(null);
  const [variant, setVariant] = useState<string>('all');
  const [layers, setLayers] = useState<Set<Category>>(() => new Set(CATEGORIES.filter(c => c.on).map(c => c.key)));
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [hideChecked, setHideChecked] = useState(false);
  // Items hidden one by one inside a category, and which category list is open.
  const [hiddenItems, setHiddenItems] = useState<Set<string>>(new Set());
  // Rooms switched off on the board; the rest close up into a square again.
  const [hiddenRooms, setHiddenRooms] = useState<Set<string>>(new Set());
  const [openCat, setOpenCat] = useState<Category | null>(null);
  // Board view: room names on/off, zoom level, and the scroll box that pans.
  const [showNames, setShowNames] = useState(true);
  // Pin size slider (1 = default), remembered on this device.
  const [pinScale, setPinScale] = useState(1);
  useEffect(() => {
    const v = Number(localStorage.getItem(PIN_SIZE_KEY));
    if (v >= PIN_SIZE_MIN && v <= PIN_SIZE_MAX) setPinScale(v);
  }, []);
  const changePinScale = (v: number) => {
    setPinScale(v);
    try { localStorage.setItem(PIN_SIZE_KEY, String(v)); } catch { /* ignore */ }
  };
  const [zoom, setZoom] = useState(1);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [boardEl, setBoardEl] = useState<HTMLDivElement | null>(null);
  const setBoard = useCallback((el: HTMLDivElement | null) => { boardRef.current = el; setBoardEl(el); }, []);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;
  const drag = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const dragMoved = useRef(false);
  const [pinMode, setPinMode] = useState(false);
  const [activeCat, setActiveCat] = useState('');
  const [editPin, setEditPin] = useState<string | null>(null);
  const [selected, setSelected] = useState<Marker | null>(null);
  // A symbol tapped on the floor board, shown in a details card over the board.
  const [boardSel, setBoardSel] = useState<{ room: string; marker: Marker } | null>(null);
  // The item row (category|name) to highlight in the side list.
  const [focusItem, setFocusItem] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reload, setReload] = useState(0);
  const initial = useRef<URLSearchParams | null>(null);
  // Spawns per room id, shared by the floor board and the room view.
  const spawnCache = useRef(new Map<string, SpawnRow[]>());
  const [cacheVer, setCacheVer] = useState(0);
  const [floorFailed, setFloorFailed] = useState<string[]>([]);
  const [floorRetry, setFloorRetry] = useState(0);
  const wide = useWide();

  // Change zoom and keep the point under (cx, cy) in place; defaults to the box centre.
  const zoomTo = useCallback((next: number, cx?: number, cy?: number) => {
    commitLive();
    const el = boardRef.current;
    const prev = zoomRef.current;
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(next * 100) / 100));
    if (z === prev) return;
    zoomRef.current = z;
    setZoom(z);
    if (el) {
      const r = el.getBoundingClientRect();
      const px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top;
      const fx = (el.scrollLeft + px) / prev, fy = (el.scrollTop + py) / prev;
      requestAnimationFrame(() => { el.scrollLeft = fx * z - px; el.scrollTop = fy * z - py; });
    }
  }, []);

  // The rooms grid inside the board, measured to zoom so every room fits.
  const gridRef = useRef<HTMLDivElement | null>(null);
  // The box around the grid that sets its width from the zoom.
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const pctRef = useRef<HTMLSpanElement | null>(null);

  // Pinch and ctrl + scroll zoom smoothly: while the gesture runs, the grid is only
  // scaled on screen (no re-layout), and the real zoom is applied once it settles.
  const live = useRef<{ s: number; tx: number; ty: number; timer: number } | null>(null);
  // Where to scroll after a gesture's zoom is applied, so nothing jumps.
  const settle = useRef<{ sl: number; st: number; tx: number; ty: number; offL: number; offT: number } | null>(null);
  // Update the zoom label's own text node, so React keeps owning it.
  const setPct = (z: number) => { const t = pctRef.current?.firstChild; if (t) t.nodeValue = `${Math.round(z * 100)}%`; };
  const clearLive = () => {
    setPct(zoomRef.current);
    const g = gridRef.current, w = wrapRef.current;
    if (g) { g.style.transform = ''; g.style.willChange = ''; }
    if (w) w.style.height = '';
  };
  const commitLive = useCallback(() => {
    const l = live.current, el = boardRef.current, w = wrapRef.current;
    live.current = null;
    if (!l) return;
    clearTimeout(l.timer);
    if (!el || !w) { clearLive(); return; }
    const z0 = zoomRef.current;
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z0 * l.s));
    settle.current = { sl: el.scrollLeft, st: el.scrollTop, tx: l.tx, ty: l.ty, offL: w.offsetLeft, offT: w.offsetTop };
    if (z === z0) { settle.current = null; clearLive(); return; }
    zoomRef.current = z;
    setZoom(z);
  }, []);
  // Once the new zoom is laid out, drop the on-screen scale and scroll so the
  // rooms stay exactly where the gesture left them.
  useLayoutEffect(() => {
    const p = settle.current, el = boardRef.current, w = wrapRef.current;
    if (!p) return;
    settle.current = null;
    clearLive();
    if (!el || !w) return;
    el.scrollLeft = p.sl - p.tx + w.offsetLeft - p.offL;
    el.scrollTop = p.st - p.ty + w.offsetTop - p.offT;
  }, [zoom]);
  // Scale the grid on screen towards `next`, keeping the point under (cx, cy) in place.
  const previewZoom = useCallback((next: number, cx: number, cy: number, settleMs: number) => {
    const el = boardRef.current, w = wrapRef.current, g = gridRef.current;
    if (!el || !w || !g) return;
    let l = live.current;
    if (!l) {
      l = live.current = { s: 1, tx: 0, ty: 0, timer: 0 };
      // Hold the box's size so the scroll area doesn't shrink mid-gesture.
      w.style.height = `${w.offsetHeight}px`;
      g.style.transformOrigin = '0 0';
      g.style.willChange = 'transform';
    }
    const z0 = zoomRef.current;
    const s2 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)) / z0;
    const r = el.getBoundingClientRect();
    const ax = cx - r.left - el.clientLeft - w.offsetLeft + el.scrollLeft;
    const ay = cy - r.top - el.clientTop - w.offsetTop + el.scrollTop;
    l.tx = ax - (ax - l.tx) * s2 / l.s;
    l.ty = ay - (ay - l.ty) * s2 / l.s;
    l.s = s2;
    g.style.transform = `translate(${l.tx}px, ${l.ty}px) scale(${l.s})`;
    setPct(z0 * s2);
    clearTimeout(l.timer);
    if (settleMs > 0) l.timer = window.setTimeout(commitLive, settleMs);
  }, [commitLive]);
  const curZoom = () => zoomRef.current * (live.current?.s ?? 1);
  // Zoom so the whole grid of rooms fits in the board box (at most 100%, which
  // already fits the width), then go back to the top-left.
  const fitAll = useCallback(() => {
    commitLive();
    const el = boardRef.current, g = gridRef.current;
    if (!el || !g) return;
    // The grid's width scales with zoom but its gaps don't, so solve for the
    // zoom where rows * cell + gaps fills the box height. Width is taken
    // without a scrollbar (the widest it gets), so the result never overflows.
    const cs = getComputedStyle(g);
    const c = cs.gridTemplateColumns.split(' ').length;
    const r = cs.gridTemplateRows.split(' ').length;
    const gap = parseFloat(cs.rowGap) || 0;
    const w = el.offsetWidth - 2 - 12; // box width minus border and padding
    const room = el.clientHeight - 12 - 2; // box height minus padding, small margin
    const fit = r > 0 && w > 0 ? (c * (room - (r - 1) * gap) / r + (c - 1) * gap) / w : 1;
    const z = Math.min(1, Math.max(ZOOM_MIN, Math.floor(fit * 100) / 100));
    zoomRef.current = z;
    setZoom(z);
    requestAnimationFrame(() => { el.scrollLeft = 0; el.scrollTop = 0; });
  }, [commitLive]);

  // Ctrl + scroll (and trackpad pinch, which arrives as ctrl + wheel) zooms the board;
  // two-finger pinch zooms it on touch screens. Listeners are non-passive so the page
  // itself doesn't zoom instead.
  useEffect(() => {
    const el = boardEl;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      // One mouse-wheel notch is about 20%; small trackpad pinch steps stay smooth.
      previewZoom(curZoom() * Math.exp(-Math.max(-20, Math.min(20, e.deltaY)) * 0.01), e.clientX, e.clientY, 150);
    };
    let pinch: { d: number; z: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => { if (e.touches.length === 2) pinch = { d: dist(e.touches), z: curZoom() }; };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinch) return;
      e.preventDefault();
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      // Applied when the fingers lift, so the pinch itself never waits on a re-layout.
      previewZoom(pinch.z * dist(e.touches) / pinch.d, cx, cy, 0);
    };
    const onEnd = (e: TouchEvent) => { if (e.touches.length < 2 && pinch) { pinch = null; commitLive(); } };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [previewZoom, commitLive, boardEl]);

  // search
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchRow[]>([]);
  const [searchFocus, setSearchFocus] = useState(false);
  const searchBox = useRef<HTMLDivElement>(null);
  const [searching, setSearching] = useState(false);
  const [hit, setHit] = useState<Hit | null>(null);
  const [hitLoading, setHitLoading] = useState(false);
  const [hitError, setHitError] = useState<string | null>(null);
  // Deep-link filter: show only pins matching one entity (e.g. a monster or chest
  // picked in the Compendium). `cat` optionally restricts to one layer.
  const [focus, setFocus] = useState<{ name: string; cat: Category | '' } | null>(null);
  const [shrines, setShrines] = useState<{ id: string; name: string }[]>([]);

  // ----- load map list, apply link params -----
  useEffect(() => {
    initial.current = readParams();
    try {
      const saved = JSON.parse(localStorage.getItem(CHECK_KEY) || '[]');
      if (Array.isArray(saved)) setChecked(new Set(saved));
    } catch { /* ignore */ }
    const lp = initial.current.get('layers');
    if (lp != null) {
      const keys = lp.split(',').filter(k => CATEGORIES.some(c => c.key === k)) as Category[];
      setLayers(new Set(keys));
    }
    const fo = initial.current.get('focus');
    if (fo) {
      const fc = initial.current.get('focuscat') || '';
      setFocus({ name: fo, cat: (CATEGORIES.some(c => c.key === fc) ? fc : '') as Category | '' });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setMapsError(null);
    ddbAll('v2/maps?limit=200&locale=en')
      .then(rows => {
        if (cancelled) return;
        setMaps(rows as MapRow[]);
        const want = initial.current?.get('map');
        const pick = rows.find(r => r.id === want) || rows.find(r => r.id === 'id.map.crypts_n') || rows.find(r => r.game_type === 'dungeon') || rows[0];
        if (pick) setMapId(pick.id);
      })
      .catch(e => { if (!cancelled) setMapsError(e.message || 'Could not load maps.'); });
    ddbAll('v2/shrines?limit=200&locale=en')
      .then(rows => { if (!cancelled) setShrines(rows.map(r => ({ id: r.id, name: r.name || prettyId(r.id) }))); })
      .catch(() => { /* shrine search just won't offer shrines */ });
    return () => { cancelled = true; };
  }, [reload]);

  // ----- load the chosen map -----
  useEffect(() => {
    if (!mapId) return;
    let cancelled = false;
    setDetail(null);
    setDetailError(null);
    ddb(`v2/maps/${encodeURIComponent(mapId)}?locale=en`)
      .then(j => {
        if (cancelled) return;
        const d = bodyOf(j) as MapDetail;
        setDetail(d);
        const p = initial.current;
        const floors = (d.floors || []).map(f => f.floor);
        const wantFloor = Number(p?.get('floor'));
        const f = floors.includes(wantFloor) ? wantFloor : floors[0] || 1;
        setFloor(f);
        const wantRoom = p?.get('room') || '';
        const rooms = d.modules || [];
        if (wantRoom && rooms.some(m => m.id === wantRoom)) {
          setRoomId(wantRoom);
          const v = p?.get('v');
          if (v) setVariant(v);
        } else {
          setRoomId('');
        }
        if (p) initial.current = null; // link params apply once
      })
      .catch(e => { if (!cancelled) setDetailError(e.message || 'Could not load this map.'); });
    return () => { cancelled = true; };
  }, [mapId, reload]);

  // ----- load the chosen room's spawns -----
  useEffect(() => {
    if (!roomId) { setSpawns(null); return; }
    let cancelled = false;
    setSpawns(null);
    setSpawnsError(null);
    setSelected(null);
    const cached = spawnCache.current.get(roomId);
    if (cached) { setSpawns(cached); return; }
    ddbAll(spawnsPath(roomId))
      .then(rows => {
        spawnCache.current.set(roomId, rows as SpawnRow[]);
        if (!cancelled) setSpawns(rows as SpawnRow[]);
      })
      .catch(e => { if (!cancelled) setSpawnsError(e.message || 'Could not load this room.'); });
    return () => { cancelled = true; };
  }, [roomId, reload]);

  // ----- load every room on the floor for the board (4 at a time) -----
  useEffect(() => {
    if (!detail) return;
    const ids = (detail.modules || []).filter(m => (m.floor ?? 1) === floor).map(m => m.id)
      .filter(id => !spawnCache.current.has(id));
    setFloorFailed([]);
    if (!ids.length) return;
    let cancelled = false;
    const queue = [...ids];
    const failed: string[] = [];
    const worker = async () => {
      while (!cancelled && queue.length) {
        const id = queue.shift()!;
        try {
          const rows = await ddbAll(spawnsPath(id));
          spawnCache.current.set(id, rows as SpawnRow[]);
          if (!cancelled) setCacheVer(v => v + 1);
        } catch {
          failed.push(id);
          if (!cancelled) setFloorFailed([...failed]);
        }
      }
    };
    Promise.all([worker(), worker(), worker(), worker()]);
    return () => { cancelled = true; };
  }, [detail, floor, floorRetry]);

  // ----- derived -----
  const groups = useMemo(() => (maps ? groupMaps(maps) : []), [maps]);
  const arenas = useMemo(() => (maps || []).filter(m => m.game_type === 'arena').sort((a, b) => a.name.localeCompare(b.name)), [maps]);
  const current = maps?.find(m => m.id === mapId);
  const currentGroup = groups.find(g => g.modes.some(m => m.id === mapId));
  const floorInfo = detail?.floors?.find(f => f.floor === floor);
  const mapModuleIds = useMemo(() => new Set((detail?.modules || []).map(m => m.id)), [detail]);
  const room = detail?.modules?.find(m => m.id === roomId);

  const bossIds = useMemo(() => {
    const s = new Set<string>();
    (detail?.floors || []).forEach(f => (f.bosses || []).forEach(b => { s.add(b.id); s.add(baseMonster(b.id)); }));
    return s;
  }, [detail]);

  const allMarkers = useMemo(() => (spawns ? toMarkers(spawns, bossIds) : []), [spawns, bossIds]);
  const variants = useMemo(() => {
    const c = new Map<string, number>();
    allMarkers.forEach(m => c.set(m.variant, (c.get(m.variant) || 0) + 1));
    return [...c.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [allMarkers]);

  // Deep-linked entity filter (from the Compendium): match marker names exactly,
  // case-insensitive, optionally restricted to one category.
  const focusMatch = useMemo(() => {
    if (!focus) return null;
    const n = focus.name.toLowerCase();
    return (m: Marker) => m.name.toLowerCase() === n && (!focus.cat || m.category === focus.cat);
  }, [focus]);

  // Markers for the chosen spawn set. "All" drops exact repeats across sets.
  const roomMarkers = useMemo(() => {
    const base = variant !== 'all' ? allMarkers.filter(m => m.variant === variant) : dedupe(allMarkers);
    return focusMatch ? base.filter(focusMatch) : base;
  }, [allMarkers, variant, focusMatch]);

  const counts = useMemo(() => {
    const c = new Map<Category, number>();
    roomMarkers.forEach(m => c.set(m.category, (c.get(m.category) || 0) + 1));
    return c;
  }, [roomMarkers]);

  const shown = useMemo(
    () => roomMarkers.filter(m => layers.has(m.category) && !hiddenItems.has(itemKey(m)) && !(hideChecked && checked.has(markerKey(roomId, m)))),
    [roomMarkers, layers, hiddenItems, hideChecked, checked, roomId],
  );

  const hitHere = useMemo(() => (hit ? hit.all.filter(l => mapModuleIds.has(l.id)) : []), [hit, mapModuleIds]);
  const hitElsewhere = hit ? hit.all.length - hitHere.length : 0;
  const hitByRoom = useMemo(() => {
    const m = new Map<string, LocationModule>();
    hitHere.forEach(l => m.set(l.id, l));
    return m;
  }, [hitHere]);

  // Every room on the floor, by name, for the show/hide list.
  const allFloorRooms = useMemo(() => (detail?.modules || [])
    .filter(m => (m.floor ?? 1) === floor)
    .slice().sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id)), [detail, floor]);
  const floorRooms = useMemo(() => {
    const f = roomFilter.trim().toLowerCase();
    return (detail?.modules || [])
      .filter(m => (m.floor ?? 1) === floor)
      .filter(m => !hiddenRooms.has(m.id))
      .filter(m => !f || (m.name || '').toLowerCase().includes(f))
      .sort((a, b) => {
        const ha = hitByRoom.has(a.id) ? 0 : 1, hb = hitByRoom.has(b.id) ? 0 : 1;
        return ha - hb || (a.name || '').localeCompare(b.name || '');
      });
  }, [detail, floor, roomFilter, hitByRoom, hiddenRooms]);

  // Every room on the floor with its spawns (all spawn sets, repeats dropped).
  const floorMarkers = useMemo(() => {
    const out = new Map<string, Marker[]>();
    floorRooms.forEach(m => {
      const rows = spawnCache.current.get(m.id);
      if (rows) {
        let list = dedupe(toMarkers(rows, bossIds));
        if (focusMatch) list = list.filter(focusMatch);
        out.set(m.id, list);
      }
    });
    return out;
    // cacheVer tells us when more rooms have loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floorRooms, bossIds, cacheVer, focusMatch]);
  const floorCounts = useMemo(() => {
    const c = new Map<Category, number>();
    floorMarkers.forEach(list => list.forEach(m => c.set(m.category, (c.get(m.category) || 0) + 1)));
    return c;
  }, [floorMarkers]);
  // Each category's items on this floor, by name, with how many there are.
  const floorItems = useMemo(() => {
    const c = new Map<Category, Map<string, number>>();
    floorMarkers.forEach(list => list.forEach(m => {
      if (!c.has(m.category)) c.set(m.category, new Map());
      const byName = c.get(m.category)!;
      byName.set(m.name, (byName.get(m.name) || 0) + 1);
    }));
    const out = new Map<Category, [string, number][]>();
    c.forEach((byName, cat) => out.set(cat, [...byName.entries()].sort((a, b) => a[0].localeCompare(b[0]))));
    return out;
  }, [floorMarkers]);
  const floorTotal = (detail?.modules || []).filter(m => (m.floor ?? 1) === floor).length;
  const floorLoaded = (detail?.modules || []).filter(m => (m.floor ?? 1) === floor && spawnCache.current.has(m.id)).length;
  // Lay the rooms out as a square: as many columns as the square root of the
  // floor's total room area (a 2x2 room counts as 4).
  const floorArea = floorRooms.reduce((n, m) => n + Math.max(1, m.size_x || 1) * Math.max(1, m.size_y || 1), 0);
  const cols = Math.max(2, Math.ceil(Math.sqrt(floorArea)));
  // Open each map, floor and room selection zoomed to fit every room.
  const layoutKey = `${cols}|${floorRooms.map(m => m.id).join(',')}`;
  useEffect(() => {
    if (!boardEl || !floorRooms.length) return;
    const id = requestAnimationFrame(fitAll);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardEl, layoutKey, fitAll]);
  // Room names grow a little as you zoom in, so they stay readable.
  const nameSize = Math.round((wide ? 12 : 11) * Math.sqrt(zoom));
  // Symbols get smaller on screen as you zoom in, so close-up rooms aren't covered.
  const markSize = Math.min(30, Math.round(Math.max(pinFloor(pinScale), (wide ? 13 : 11) * pinScale / Math.sqrt(zoom))));
  // Each symbol's clickable area is a little bigger than the symbol, so a click
  // near it opens its details rather than the room.
  const pinHit = Math.max(22, markSize + 12);
  const oddsMode = tierMode(mapId);
  const oddsFamily = detail?.type || '';

  // ----- pins (signed-in accounts only) -----
  const pinState = usePins(mapId);
  const floorRoomIds = useMemo(() => new Set((detail?.modules || []).filter(m => (m.floor ?? 1) === floor).map(m => m.id)), [detail, floor]);
  const floorPins = useMemo(() => pinState.visiblePins.filter(p => p.floor === floor && floorRoomIds.has(p.room)), [pinState.visiblePins, floor, floorRoomIds]);
  const roomName = (id: string) => { const m = (detail?.modules || []).find(x => x.id === id); return m ? m.name || prettyId(m.id) : prettyId(id); };
  const addPin = async (room: string, fx: number, fy: number) => {
    if (!activeCat) return;
    let id = '';
    await pinState.run(async () => {
      const d = await pinState.call<{ id: string }>('/pins', 'POST', { categoryId: activeCat, map: mapId, floor, room, fx: Math.min(1, Math.max(0, fx)), fy: Math.min(1, Math.max(0, fy)) });
      id = d.id;
    });
    if (id) setEditPin(id);
  };
  const goToPin = (p: Pin, scroll = true) => {
    setEditPin(p.id);
    if (scroll) document.getElementById(`tile-${p.room}`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  };
  useEffect(() => { setPinMode(false); setHiddenRooms(new Set()); }, [mapId]);
  useEffect(() => { setBoardSel(null); setFocusItem(null); }, [mapId, floor]);

  // Drag with the mouse to move around the board (touch screens scroll natively).
  const onBoardDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = boardRef.current; if (!el) return;
    drag.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
    dragMoved.current = false;
  };
  const onBoardMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current, el = boardRef.current;
    if (!d || !el) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!dragMoved.current && Math.hypot(dx, dy) < 5) return;
    dragMoved.current = true;
    el.scrollLeft = d.sl - dx; el.scrollTop = d.st - dy;
  };

  // Keep the address bar in step so "Copy link" and refresh land on the same view.
  const shareUrl = useCallback(() => {
    const p = new URLSearchParams();
    if (mapId) p.set('map', mapId);
    if (floor) p.set('floor', String(floor));
    if (roomId) p.set('room', roomId);
    if (roomId && variant !== 'all') p.set('v', variant);
    if (focus) { p.set('focus', focus.name); if (focus.cat) p.set('focuscat', focus.cat); }
    const def = CATEGORIES.filter(c => c.on).map(c => c.key);
    const now = CATEGORIES.filter(c => layers.has(c.key)).map(c => c.key);
    if (def.join(',') !== now.join(',')) p.set('layers', now.join(','));
    return `${window.location.origin}${window.location.pathname}?${p.toString()}`;
  }, [mapId, floor, roomId, variant, layers, focus]);

  useEffect(() => {
    if (!mapId || initial.current) return;
    window.history.replaceState(null, '', shareUrl());
  }, [shareUrl, mapId]);

  // ----- actions -----
  const pickMap = (id: string) => { setMapId(id); setRoomId(''); setVariant('all'); };
  // Expeditions = dungeon maps, Skirmishes = arena maps.
  const kind: 'expedition' | 'skirmish' = current?.game_type === 'arena' ? 'skirmish' : 'expedition';
  const pickKind = (k: 'expedition' | 'skirmish') => {
    if (k === kind) return;
    if (k === 'skirmish') { if (arenas[0]) pickMap(arenas[0].id); return; }
    const g = groups.find(x => x.key === 'crypts') || groups[0];
    const keep = g && (g.modes.find(m => modeOf(m.id) === 'n') || g.modes[0]);
    if (keep) pickMap(keep.id);
  };
  const openRoom = (id: string) => {
    setRoomId(id); setVariant('all'); setSelected(null);
    requestAnimationFrame(() => document.getElementById('room-view')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const toggleItem = (cat: Category, name: string) => {
    const k = `${cat}|${name}`;
    // Ticking an item in a hidden category turns the category back on with that item shown.
    if (!layers.has(cat)) {
      setHiddenItems(prev => { const n = new Set(prev); n.delete(k); return n; });
      setLayers(prev => new Set(prev).add(cat));
      return;
    }
    setHiddenItems(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  };
  const setCatItems = (cat: Category, show: boolean) => {
    const names = (floorItems.get(cat) || []).map(([n]) => `${cat}|${n}`);
    setHiddenItems(prev => { const n = new Set(prev); names.forEach(k => (show ? n.delete(k) : n.add(k))); return n; });
    if (show && !layers.has(cat)) setLayers(prev => new Set(prev).add(cat));
  };
  // Open the symbol's category list and highlight its item row; scroll to it when asked
  // (the side list sits beside the board on wide screens, above it on phones).
  const showInList = (m: Marker, scroll: boolean) => {
    const k = itemKey(m);
    setOpenCat(m.category);
    setFocusItem(k);
    requestAnimationFrame(() => {
      const row = document.querySelector(`[data-item="${CSS.escape(k)}"]`);
      if (row && scroll) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else if (row && window.matchMedia('(min-width: 1024px)').matches) row.scrollIntoView({ block: 'nearest' });
    });
  };
  const pickBoardMarker = (room: string, m: Marker) => { setBoardSel({ room, marker: m }); showInList(m, false); };
  const pickRoomMarker = (m: Marker | null) => { setSelected(m); if (m) showInList(m, false); else setFocusItem(null); };
  const toggleLayer = (k: Category) => setLayers(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const saveChecked = (n: Set<string>) => { setChecked(n); try { localStorage.setItem(CHECK_KEY, JSON.stringify([...n])); } catch { /* ignore */ } };
  const toggleChecked = (m: Marker) => {
    const k = markerKey(roomId, m);
    const n = new Set(checked);
    if (n.has(k)) n.delete(k); else n.add(k);
    saveChecked(n);
  };
  const resetRoomChecks = () => saveChecked(new Set([...checked].filter(k => !k.startsWith(`${roomId}|`))));
  const roomCheckedCount = useMemo(() => roomMarkers.filter(m => checked.has(markerKey(roomId, m))).length, [roomMarkers, checked, roomId]);

  const copyLink = async () => {
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { window.prompt('Copy this link', url); }
  };

  // ----- search -----
  // Close the results list when the user taps anywhere outside the search box.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (searchBox.current && !searchBox.current.contains(e.target as Node)) setSearchFocus(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return; }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(() => {
      ddb(`v2/search?q=${encodeURIComponent(term)}&limit=6&locale=en`)
        .then(j => {
          if (cancelled) return;
          const rows = rowsOf(j).filter((r: SearchRow) => ['item', 'monster', 'container'].includes(r.type));
          const lower = term.toLowerCase();
          const shrineRows: SearchRow[] = shrines
            .filter(s => s.name.toLowerCase().includes(lower) || s.id.toLowerCase().includes(lower.replace(/\s+/g, '_')))
            .map(s => ({ type: 'shrine', id: s.id, name: s.name }));
          setResults([...shrineRows, ...rows].slice(0, 14));
        })
        .catch(() => { if (!cancelled) setResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q, shrines]);

  const pickResult = async (r: SearchRow) => {
    setHitLoading(true); setHitError(null); setHit(null); setSearchFocus(false);
    try {
      let locs: LocationModule[] = [];
      if (r.type === 'shrine') locs = extractLocations(await ddb(`v2/shrines/${encodeURIComponent(r.id)}?locale=en`));
      else if (r.type === 'container') locs = extractLocations(await ddb(`v2/containers/${encodeURIComponent(r.id)}?locale=en`));
      else if (r.type === 'monster') locs = extractLocations(await ddb(`v2/monsters/${encodeURIComponent(r.id)}/locations?locale=en`));
      else if (r.type === 'item') {
        // Sources are listed per item variant; the search row's icon id names one.
        const vid = r.icon_id && r.icon_id.startsWith('id.item.') ? r.icon_id : r.id;
        let srcJson: any;
        try { srcJson = await ddb(`v2/items/${encodeURIComponent(vid)}/sources?locale=en`); }
        catch (e) { if (vid === r.id) throw e; srcJson = await ddb(`v2/items/${encodeURIComponent(r.id)}/sources?locale=en`); }
        const src = bodyOf(srcJson) || {};
        locs = extractLocations(src.world_spawns || []);
        const cIds = [...new Set(((src.containers || []) as any[]).map(c => c.container_id || c.id).filter(Boolean))].slice(0, 5) as string[];
        const mIds = [...new Set(((src.drops || []) as any[]).map(d => d.monster_id || (typeof d.id === 'string' && d.id.startsWith('id.monster.') ? d.id : '')).filter(Boolean))].slice(0, 3) as string[];
        const more = await Promise.all([
          ...cIds.map(id => ddb(`v2/containers/${encodeURIComponent(id)}?locale=en`).then(extractLocations).catch(() => [])),
          ...mIds.map(id => ddb(`v2/monsters/${encodeURIComponent(id)}/locations?locale=en`).then(extractLocations).catch(() => [])),
        ]);
        more.forEach(list => locs.push(...list));
      }
      const merged = new Map<string, LocationModule>();
      locs.forEach(l => {
        const p = merged.get(l.id);
        if (p) p.points.push(...l.points); else merged.set(l.id, { ...l, points: [...l.points] });
      });
      const all = [...merged.values()];
      const here = all.filter(l => mapModuleIds.has(l.id));
      setHit({ label: r.name, kind: r.type, all });
      if (here.length) {
        const floors = new Set(here.map(l => detail?.modules?.find(m => m.id === l.id)?.floor ?? 1));
        if (!floors.has(floor)) setFloor([...floors][0]);
      }
    } catch (e: any) {
      setHitError(e?.message || 'Search failed.');
    } finally {
      setHitLoading(false);
    }
  };

  // ---------- render ----------
  if (mapsError) {
    return <Shell><LoadError message={mapsError} onRetry={() => setReload(x => x + 1)} /></Shell>;
  }

  return (
    <Shell>
      <h1 className="text-3xl sm:text-4xl font-bold text-[#f3ecd0] mb-1 mt-3" style={{ fontFamily: HEADING, textShadow: '2px 2px 8px rgba(0,0,0,0.9)' }}>
        Dungeon Map
      </h1>
      <p className="text-[#aebcb1] text-sm mb-5">
        Dungeons are built from random rooms. Every room on the floor is shown below with its chests, shrines, portals, ores and monsters. Tap a room to zoom in.
      </p>

      {!maps ? (
        <div className="py-16 text-center"><Loader /></div>
      ) : (
        <>
          <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-5 lg:items-start">
          {/* side panel: map picker, search, floors, layers, pins */}
          <aside className="lg:sticky lg:top-3 lg:max-h-[calc(100vh-1.5rem)] lg:overflow-y-auto lg:pr-1 relative z-20">
            {/* map + mode picker (raised so the search list sits over the panels below) */}
            <section className="bb-panel rounded-xl border border-[#e6c65a]/25 p-3 sm:p-4 mb-3 relative z-20">
              <div className="flex flex-col sm:flex-row lg:flex-col gap-3 sm:items-end lg:items-stretch">
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Map type">
                  {([['expedition', 'Expeditions'], ['skirmish', 'Skirmishes']] as const).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => pickKind(k)}
                      aria-pressed={kind === k}
                      disabled={k === 'skirmish' && arenas.length === 0}
                      className={`px-3 py-2 rounded-lg border text-sm font-semibold transition-colors ${kind === k ? 'border-[#e6c65a] bg-[#e6c65a]/15 text-[#e6c65a]' : 'border-white/15 text-[#f3ecd0] hover:bg-white/10'} disabled:opacity-40`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="flex-1 min-w-0">
                  <span className="block text-xs text-white/60 mb-1">Map</span>
                  <select
                    value={currentGroup ? currentGroup.key : mapId}
                    onChange={e => {
                      const g = groups.find(x => x.key === e.target.value);
                      if (g) {
                        const mode = current ? modeOf(current.id) : 'n';
                        const keep = g.modes.find(m => modeOf(m.id) === mode) || g.modes[0];
                        pickMap(keep.id);
                      } else pickMap(e.target.value);
                    }}
                    className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-[#f3ecd0]"
                  >
                    {kind === 'expedition'
                      ? groups.map(g => <option key={g.key} value={g.key}>{g.label}</option>)
                      : arenas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                {currentGroup && currentGroup.modes.length > 1 && (
                  <div>
                    <span className="block text-xs text-white/60 mb-1">Mode</span>
                    <div className="flex flex-wrap gap-1.5">
                      {currentGroup.modes.map(m => (
                        <Chip key={m.id} active={m.id === mapId} onClick={() => pickMap(m.id)}>{modeLabel(m)}</Chip>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* search */}
              <div className="mt-3 relative" ref={searchBox}>
                <span className="block text-xs text-white/60 mb-1">Find on this map</span>
                <input
                  value={q}
                  onChange={e => { setQ(e.target.value); setSearchFocus(true); }}
                  onFocus={() => setSearchFocus(true)}
                  onClick={() => setSearchFocus(true)}
                  onKeyDown={e => { if (e.key === 'Escape') { setSearchFocus(false); (e.target as HTMLInputElement).blur(); } }}
                  placeholder="Item, chest, monster or shrine (e.g. Ornate Chest, Cave Troll)"
                  className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-[#f3ecd0] placeholder:text-white/35"
                />
                {searchFocus && (searching || results.length > 0) && q.trim().length >= 2 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-[#e6c65a]/30 bg-[#0f2219] shadow-2xl max-h-72 overflow-auto">
                    {searching && results.length === 0 && <div className="px-3 py-2 text-sm text-white/50">Searching...</div>}
                    {results.map(r => (
                      <button key={`${r.type}:${r.id}`} onClick={() => pickResult(r)} className="w-full text-left px-3 py-2 hover:bg-white/5 flex items-center gap-2">
                        {r.icon_url ? <img src={r.icon_url} alt="" className="w-7 h-7 object-contain shrink-0" /> : <span className="w-7 h-7 shrink-0" />}
                        <span className="min-w-0">
                          <span className="block text-sm text-[#f3ecd0] truncate">{r.name}</span>
                          <span className="block text-[11px] text-white/45 capitalize">{r.type}{r.subtitle ? ` · ${r.subtitle}` : ''}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {hitLoading && <div className="mt-2 text-sm text-white/60">Looking up where it spawns...</div>}
              {hitError && <div className="mt-2 text-sm text-red-300">{hitError}</div>}
              {hit && (
                <div className="mt-3 rounded-lg border border-[#e6c65a]/30 bg-[#e6c65a]/5 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm text-[#f3ecd0]">
                      <b>{hit.label}</b>{' '}
                      {hitHere.length
                        ? `is in ${hitHere.length} room${hitHere.length === 1 ? '' : 's'} on this map.`
                        : 'has no known spawn rooms on this map.'}
                      {hitElsewhere > 0 && <span className="text-white/50"> Also in {hitElsewhere} room{hitElsewhere === 1 ? '' : 's'} on other maps.</span>}
                      {hit.kind === 'item' && <span className="block text-[11px] text-white/45 mt-1">Item results come from the chests and monsters that drop it (the top few) and world spawns.</span>}
                    </div>
                    <button onClick={() => setHit(null)} className="text-white/50 hover:text-white text-sm shrink-0">Clear</button>
                  </div>
                  {hitHere.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {hitHere.map(l => {
                        const m = detail?.modules?.find(x => x.id === l.id);
                        return (
                          <Chip key={l.id} active={l.id === roomId} onClick={() => { if (m?.floor && m.floor !== floor) setFloor(m.floor); openRoom(l.id); }}>
                            {m?.name || l.name}{(detail?.floors?.length || 0) > 1 && m?.floor ? ` (F${m.floor})` : ''} · {l.points.length || '?'}
                          </Chip>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
            {detail && !detailError && (
              <>
                {/* floors */}
                {(detail.floors || []).length > 1 && (
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {(detail.floors || []).map(f => (
                      <Chip key={f.floor} active={f.floor === floor} onClick={() => setFloor(f.floor)}>
                        Floor {f.floor}{f.module_type ? ` · ${prettyId(f.module_type)}` : ''}
                      </Chip>
                    ))}
                  </div>
                )}
                <section className="bb-panel rounded-xl border border-[#e6c65a]/25 p-3 sm:p-4 mb-3 text-sm">
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2 mb-2">
                    <Stat label="Rooms on floor" value={(detail.modules || []).filter(m => (m.floor ?? 1) === floor).length} />
                    <Stat label="Layout" value={floorInfo?.layout_size ? `Random ${floorInfo.layout_size}x${floorInfo.layout_size}` : 'Fixed'} />
                    <Stat label="Monster types (map)" value={detail.counts?.monsters ?? '?'} />
                    <Stat label="Container types (map)" value={detail.counts?.containers ?? '?'} />
                  </div>
                  {(floorInfo?.bosses || []).length > 0 && (
                    <p className="text-[#f3ecd0]"><span className="text-white/55">Bosses: </span>{floorInfo!.bosses!.map(b => b.name || prettyId(b.id)).join(', ')}</p>
                  )}
                  {describeConstraints(floorInfo?.constraints).length > 0 && (
                    <p className="text-white/70 mt-1"><span className="text-white/55">Each layout has </span>{describeConstraints(floorInfo?.constraints).join(' · ')}</p>
                  )}
                </section>
                <div className="bb-panel rounded-xl border border-[#e6c65a]/25 p-2.5 mb-3">
                  <input
                    value={roomFilter}
                    onChange={e => setRoomFilter(e.target.value)}
                    placeholder="Filter rooms by name"
                    className="w-full mb-2 bg-black/40 border border-white/15 rounded-lg px-3 py-1.5 text-sm text-[#f3ecd0] placeholder:text-white/35"
                  />
                  <details className="mb-2 rounded-lg border border-white/10 bg-black/20" data-testid="room-toggles">
                    <summary className="cursor-pointer px-2.5 py-1.5 text-sm text-[#f3ecd0] flex items-center justify-between">
                      <span>Rooms shown</span>
                      <span className="text-xs text-white/55">{allFloorRooms.length - allFloorRooms.filter(m => hiddenRooms.has(m.id)).length}/{allFloorRooms.length}</span>
                    </summary>
                    <div className="px-2 pb-2">
                      <div className="flex gap-1.5 mb-1">
                        <SmallBtn onClick={() => setHiddenRooms(prev => { const n = new Set(prev); allFloorRooms.forEach(m => n.delete(m.id)); return n; })}>Show all</SmallBtn>
                        <SmallBtn onClick={() => setHiddenRooms(prev => { const n = new Set(prev); allFloorRooms.forEach(m => n.add(m.id)); return n; })}>Hide all</SmallBtn>
                      </div>
                      <ul className="max-h-60 overflow-auto">
                        {allFloorRooms.map(m => (
                          <li key={m.id}>
                            <label className="flex items-center gap-2 px-1 py-1 rounded cursor-pointer hover:bg-white/5 text-sm text-[#f3ecd0]">
                              <input type="checkbox" className="accent-[#e6c65a]" checked={!hiddenRooms.has(m.id)}
                                onChange={() => setHiddenRooms(prev => { const n = new Set(prev); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })} />
                              <span className="flex-1 min-w-0 truncate">{m.name || prettyId(m.id)}</span>
                              {((m.size_x || 1) > 1 || (m.size_y || 1) > 1) && <span className="text-[11px] text-white/45">{m.size_x || 1}x{m.size_y || 1}</span>}
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </details>
                  <div className="space-y-1">
                    {CATEGORIES.map(c => {
                      const on = layers.has(c.key);
                      const n = floorCounts.get(c.key) || 0;
                      const items = floorItems.get(c.key) || [];
                      const off = items.filter(([nm]) => hiddenItems.has(`${c.key}|${nm}`)).length;
                      const open = openCat === c.key;
                      return (
                        <div key={c.key} className={`rounded-lg border transition-colors ${on ? 'border-[#e6c65a]/50 bg-white/5' : 'border-white/10'} ${n ? '' : 'opacity-50'}`}>
                          <div className="flex items-center">
                            <button
                              onClick={() => toggleLayer(c.key)}
                              aria-pressed={on}
                              className={`flex-1 min-w-0 flex items-center gap-1.5 pl-1 pr-2 py-1 text-xs text-left ${on ? 'text-[#f3ecd0]' : 'text-white/40'}`}
                            >
                              <CatIcon cat={c.key} size={18} faded={!on} />
                              <span className="truncate">{c.label}</span>
                              <span className="text-white/45 ml-auto shrink-0">{off ? `${n} · ${off} hidden` : n}</span>
                            </button>
                            {items.length > 0 && (
                              <button
                                onClick={() => setOpenCat(open ? null : c.key)}
                                aria-expanded={open}
                                aria-label={`${open ? 'Close' : 'Open'} ${c.label} item list`}
                                title={`${items.length} item${items.length === 1 ? '' : 's'}`}
                                className="shrink-0 px-2.5 py-1 text-xs text-white/60 hover:text-[#e6c65a] border-l border-white/10"
                              >
                                {items.length} {open ? '\u25BE' : '\u25B8'}
                              </button>
                            )}
                          </div>
                          {open && (
                            <div className="border-t border-white/10 px-2 py-1.5">
                              <div className="flex gap-1.5 mb-1">
                                <SmallBtn onClick={() => setCatItems(c.key, true)}>Show all</SmallBtn>
                                <SmallBtn onClick={() => setCatItems(c.key, false)}>Hide all</SmallBtn>
                              </div>
                              <ul className="max-h-60 overflow-auto">
                                {items.map(([nm, cnt]) => (
                                  <li key={nm} data-item={`${c.key}|${nm}`}>
                                    <label className={`flex items-center gap-2 px-1 py-1 rounded cursor-pointer hover:bg-white/5 text-xs text-[#f3ecd0] ${focusItem === `${c.key}|${nm}` ? 'bg-[#e6c65a]/20 ring-1 ring-[#e6c65a]' : ''}`}>
                                      <input type="checkbox" checked={on && !hiddenItems.has(`${c.key}|${nm}`)} onChange={() => toggleItem(c.key, nm)} className="accent-[#e6c65a]" />
                                      <span className="flex-1 min-w-0 break-words">{nm}</span>
                                      <span className="text-white/45 shrink-0">{cnt}</span>
                                    </label>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
                    <SmallBtn onClick={() => setLayers(new Set(CATEGORIES.map(c => c.key)))}>Show all</SmallBtn>
                    <SmallBtn onClick={() => setLayers(new Set())}>Hide all</SmallBtn>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[#f3ecd0]">
                      <input type="checkbox" checked={hideChecked} onChange={e => setHideChecked(e.target.checked)} className="accent-[#e6c65a]" />
                      Hide checked
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[#f3ecd0]">
                      <input type="checkbox" checked={showNames} onChange={e => setShowNames(e.target.checked)} className="accent-[#e6c65a]" />
                      Room names
                    </label>
                    <span className="text-white/45 w-full">
                      {floorLoaded < floorTotal ? `Loading spawns ${floorLoaded}/${floorTotal}` : 'All spawn sets shown'}
                    </span>
                    {floorFailed.length > 0 && (
                      <SmallBtn onClick={() => setFloorRetry(x => x + 1)}>Retry {floorFailed.length} room{floorFailed.length === 1 ? '' : 's'}</SmallBtn>
                    )}
                  </div>
                </div>
                <PinsPanel
                  st={pinState}
                  floorPins={floorPins}
                  roomName={roomName}
                  pinMode={pinMode}
                  setPinMode={setPinMode}
                  activeCat={activeCat}
                  setActiveCat={setActiveCat}
                  editPin={editPin}
                  setEditPin={setEditPin}
                  goToPin={goToPin}
                />
              </>
            )}
          </aside>

          <div className="min-w-0">
          {detailError ? (
            <LoadError compact message={detailError} onRetry={() => setReload(x => x + 1)} />
          ) : !detail ? (
            <div className="py-16 text-center"><Loader /></div>
          ) : (
            <>
              {focus && (
                <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#e6c65a]/40 bg-[#e6c65a]/10 px-3 py-2 text-sm">
                  <span className="text-[#f3ecd0] flex-1">
                    Showing only <b>{focus.name}</b> pins{focus.cat ? ` (${CATEGORIES.find(c => c.key === focus.cat)?.label})` : ''}
                  </span>
                  <button onClick={() => setFocus(null)} className="px-2.5 py-1 rounded-md border border-white/20 text-xs text-white/70 hover:bg-white/10">Show everything</button>
                </div>
              )}
              {/* room view */}
              {roomId && (
                <section id="room-view" className="mb-5 scroll-mt-4">
                  <RoomView
                    room={room}
                    loading={!spawns && !spawnsError}
                    error={spawnsError}
                    onRetry={() => setReload(x => x + 1)}
                    markers={shown}
                    hitPoints={hitByRoom.get(roomId)?.points || []}
                    hitLabel={hit?.label}
                    selected={selected}
                    onSelect={pickRoomMarker}
                    isChecked={m => checked.has(markerKey(roomId, m))}
                    full={full}
                    setFull={setFull}
                    pinScale={pinScale}
                    onClose={() => { setRoomId(''); setFull(false); }}
                    toolbar={
                      <button onClick={copyLink} className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-[#f3ecd0] hover:bg-white/10">
                        {copied ? 'Link copied' : 'Copy link'}
                      </button>
                    }
                  />

                  {selected && (
                    <div className="mt-2 rounded-lg border border-white/15 bg-black/40 p-3">
                      <PinDetails
                        key={`${roomId}|${selected.key}`}
                        marker={selected}
                        mode={oddsMode}
                        family={oddsFamily}
                        floor={floor}
                        onClose={() => pickRoomMarker(null)}
                        onShowInList={() => showInList(selected, true)}
                        actions={
                          <>
                            <button onClick={() => toggleChecked(selected)} className="px-2.5 py-1.5 rounded-lg border border-[#e6c65a]/40 text-[#e6c65a] text-xs hover:bg-[#e6c65a]/10">
                              {checked.has(markerKey(roomId, selected)) ? 'Unmark' : 'Mark checked'}
                            </button>
                            <button onClick={() => setBoardSel({ room: roomId, marker: selected })} className="px-2.5 py-1.5 rounded-lg border border-white/15 text-xs text-[#f3ecd0] hover:bg-white/10">
                              Full details
                            </button>
                          </>
                        }
                      />
                      <div className="text-white/35 text-[11px] mt-1">
                        {selected.variant ? `Spawn set ${selected.variant} · ` : ''}x {Math.round(selected.x)}, y {Math.round(selected.y)}, height {Math.round(selected.z)}
                      </div>
                    </div>
                  )}

                  {spawns && (
                    <div className="mt-3 bb-panel rounded-xl border border-[#e6c65a]/25 p-3 sm:p-4">
                      {variants.length > 1 && (
                        <div className="mb-3">
                          <span className="block text-xs text-white/60 mb-1">Spawn set (DarkerDB&apos;s code for this version of the room)</span>
                          <div className="flex flex-wrap gap-1.5">
                            <Chip active={variant === 'all'} onClick={() => setVariant('all')}>All</Chip>
                            {variants.map(([v, n]) => (
                              <Chip key={v || 'none'} active={variant === v} onClick={() => setVariant(v)}>{v || 'base'} · {n}</Chip>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <span className="text-xs text-white/60">Layers</span>
                        <div className="flex gap-1.5">
                          <SmallBtn onClick={() => setLayers(new Set(CATEGORIES.map(c => c.key)))}>Show all</SmallBtn>
                          <SmallBtn onClick={() => setLayers(new Set())}>Hide all</SmallBtn>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                        {CATEGORIES.map(c => (
                          <label key={c.key} className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer hover:bg-white/5 ${counts.get(c.key) ? '' : 'opacity-40'}`}>
                            <input type="checkbox" checked={layers.has(c.key)} onChange={() => toggleLayer(c.key)} className="accent-[#e6c65a]" />
                            <CatIcon cat={c.key} size={18} />
                            <span className="text-sm text-[#f3ecd0] flex-1">{c.label}</span>
                            <span className="text-xs text-white/50">{counts.get(c.key) || 0}</span>
                          </label>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 mt-3 pt-3 border-t border-white/10 text-sm">
                        <label className="flex items-center gap-2 cursor-pointer text-[#f3ecd0]">
                          <input type="checkbox" checked={hideChecked} onChange={e => setHideChecked(e.target.checked)} className="accent-[#e6c65a]" />
                          Hide checked
                        </label>
                        <span className="text-white/50 text-xs">{roomCheckedCount} checked in this room</span>
                        {roomCheckedCount > 0 && <SmallBtn onClick={resetRoomChecks}>Reset checks</SmallBtn>}
                      </div>

                      <details className="mt-3 pt-3 border-t border-white/10">
                        <summary className="cursor-pointer text-sm text-[#e6c65a]">List of {shown.length} shown spawn{shown.length === 1 ? '' : 's'}</summary>
                        <ul className="mt-2 max-h-72 overflow-auto divide-y divide-white/5">
                          {shown
                            .slice()
                            .sort((a, b) => CATEGORIES.findIndex(c => c.key === a.category) - CATEGORIES.findIndex(c => c.key === b.category) || a.name.localeCompare(b.name))
                            .map(m => {
                              const cat = CATEGORIES.find(c => c.key === m.category)!;
                              const done = checked.has(markerKey(roomId, m));
                              return (
                                <li key={m.key}>
                                  <button onClick={() => pickRoomMarker(m)} className={`w-full text-left flex items-center gap-2 px-1 py-1.5 hover:bg-white/5 ${selected?.key === m.key ? 'bg-white/10' : ''}`}>
                                    <CatIcon cat={cat.key} size={16} />
                                    <span className={`text-sm flex-1 ${done ? 'line-through text-white/40' : 'text-[#f3ecd0]'}`}>{m.name}</span>
                                    {m.note && <span className="text-[11px] text-white/45">{m.note}</span>}
                                  </button>
                                </li>
                              );
                            })}
                        </ul>
                      </details>
                    </div>
                  )}
                </section>
              )}

              {/* every room on the floor, each with its spawns */}
              <section>
                <div className="flex flex-wrap items-center gap-1.5 mb-2 text-xs">
                  <h2 className="text-lg font-bold text-[#f3ecd0] mr-auto" style={{ fontFamily: HEADING }}>All rooms on this floor</h2>
                  <SmallBtn onClick={() => zoomTo(zoom / 1.25)} label="Zoom out">−</SmallBtn>
                  <span ref={pctRef} className="w-12 text-center text-[#f3ecd0]">{`${Math.round(zoom * 100)}%`}</span>
                  <SmallBtn onClick={() => zoomTo(zoom * 1.25)} label="Zoom in">+</SmallBtn>
                  <SmallBtn onClick={fitAll}>Fit</SmallBtn>
                  <label className="flex items-center gap-1.5 ml-2 text-[#f3ecd0]">
                    Pin size
                    <input type="range" min={PIN_SIZE_MIN} max={PIN_SIZE_MAX} step={0.05} value={pinScale}
                      onChange={e => changePinScale(Number(e.target.value))}
                      aria-label="Pin size" className="w-20 sm:w-28 accent-[#e6c65a]" />
                  </label>
                  <span className="w-full text-white/40 text-[11px]">{wide ? 'Ctrl + scroll or pinch to zoom, drag to move around.' : 'Pinch to zoom, drag to move around.'}</span>
                </div>
                {floorRooms.length === 0 ? (
                  <p className="text-white/50 text-sm py-6 text-center">{allFloorRooms.length > 0 && allFloorRooms.every(m => hiddenRooms.has(m.id)) ? 'Every room is hidden. Turn some back on under Rooms shown.' : 'No rooms match.'}</p>
                ) : (
                  <div className="relative">
                  <div
                    ref={setBoard}
                    onPointerDown={onBoardDown}
                    onPointerMove={onBoardMove}
                    onPointerUp={() => { drag.current = null; }}
                    onPointerLeave={() => { drag.current = null; }}
                    onClickCapture={e => { if (dragMoved.current) { e.stopPropagation(); e.preventDefault(); dragMoved.current = false; } }}
                    className={`relative overflow-auto rounded-xl border border-[#e6c65a]/25 bg-black/30 p-1.5 h-[75vh] lg:h-[calc(100vh-4rem)] select-none ${pinMode ? 'cursor-crosshair' : 'cursor-grab'}`}
                    style={{ touchAction: 'pan-x pan-y' }}
                  >
                  <div ref={wrapRef} style={{ containerType: 'inline-size', width: `${zoom * 100}%`, margin: zoom < 1 ? '0 auto' : undefined }}>
                    {/* Rooms sit flush against each other, with no gap between them. */}
                    <div
                      ref={gridRef}
                      className="grid isolate"
                      style={{
                        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                        gridAutoRows: `calc(100cqw / ${cols})`,
                        gridAutoFlow: 'dense',
                      }}
                    >
                      {floorRooms.map(m => {
                        const h = hitByRoom.get(m.id);
                        const sx = Math.max(1, m.size_x || 1), sy = Math.max(1, m.size_y || 1);
                        const b = defaultBounds(sx, sy);
                        const list = (floorMarkers.get(m.id) || []).filter(k => layers.has(k.category) && !hiddenItems.has(itemKey(k)) && !(hideChecked && checked.has(markerKey(m.id, k))));
                        const loaded = floorMarkers.has(m.id);
                        return (
                          <button
                            key={m.id}
                            id={`tile-${m.id}`}
                            onClick={e => {
                              if (pinMode) {
                                const r = e.currentTarget.getBoundingClientRect();
                                addPin(m.id, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
                                return;
                              }
                              openRoom(m.id);
                            }}
                            title={m.name || prettyId(m.id)}
                            className="group/room relative text-left overflow-hidden bg-black/50"
                            style={{ gridColumn: `span ${Math.min(sx, cols)}`, gridRow: `span ${sy}` }}
                          >
                            {m.has_image !== false && m.image_url
                              ? <img src={m.image_url} alt="" loading="lazy" draggable={false} className="absolute inset-0 w-full h-full" />
                              : <div className="absolute inset-0 flex items-center justify-center text-white/25 text-xs">No image</div>}
                            {(h?.points || []).map((p, i) => {
                              const pos = toPercent(p.x, p.y, b);
                              return (
                                <span key={`h${i}`} className="absolute rounded-full border-2 border-[#facc15] animate-pulse pointer-events-none"
                                  style={{ left: `${pos.left}%`, top: `${pos.top}%`, width: 18, height: 18, transform: 'translate(-50%, -50%)', boxShadow: '0 0 6px #facc15' }} />
                              );
                            })}
                            {list.map(k => {
                              const pos = toPercent(k.x, k.y, b);
                              const on = boardSel?.room === m.id && boardSel.marker.key === k.key;
                              const label = `${k.name} · ${CATEGORIES.find(c => c.key === k.category)?.label || ''}`;
                              return (
                                <span
                                  key={k.key}
                                  role="button"
                                  tabIndex={0}
                                  aria-label={label}
                                  data-marker={k.name}
                                  onClick={e => { if (pinMode) return; e.stopPropagation(); pickBoardMarker(m.id, k); }}
                                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pickBoardMarker(m.id, k); } }}
                                  className={`group absolute flex items-center justify-center cursor-pointer ${on ? 'z-20' : 'z-[1] hover:z-20'}`}
                                  style={{ left: `${pos.left}%`, top: `${pos.top}%`, width: pinHit, height: pinHit, transform: 'translate(-50%, -50%)' }}
                                >
                                  <span style={{ filter: on ? 'drop-shadow(0 0 4px #fff)' : undefined }}>
                                    <CatIcon cat={k.category} size={on ? markSize + 4 : markSize} faded={checked.has(markerKey(m.id, k))} ring={on} />
                                  </span>
                                  <span className="pointer-events-none absolute left-1/2 bottom-full mb-0.5 -translate-x-1/2 whitespace-nowrap rounded bg-black/85 px-1.5 py-0.5 text-[11px] leading-tight text-[#f3ecd0] opacity-0 group-hover:opacity-100 group-focus:opacity-100">
                                    {label}
                                  </span>
                                </span>
                              );
                            })}
                            {!loaded && <span className="absolute top-1 right-1 text-[10px] px-1.5 py-0.5 rounded bg-black/70 text-white/60">Loading</span>}
                            {h && <span className="absolute top-1 left-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#facc15] text-black">{h.points.length || '?'} found</span>}
                            {floorPins.filter(p => p.room === m.id).map(p => (
                              <span key={p.id} title={p.note || pinState.catById.get(p.categoryId)?.name || 'Pin'} onClick={e => { e.stopPropagation(); goToPin(p, false); }}
                                className="absolute z-10 cursor-pointer" style={{ left: `${p.fx * 100}%`, top: `${p.fy * 100}%`, transform: 'translate(-50%, -100%)' }}>
                                <PinIcon color={pinState.catById.get(p.categoryId)?.color || '#999'} size={Math.round((editPin === p.id ? 28 : 22) * pinScale)} ring={editPin === p.id} />
                              </span>
                            ))}
                            {/* Outline drawn on top of the picture, so rooms keep touching. */}
                            <span className={`pointer-events-none absolute inset-0 z-[2] border ${m.id === roomId ? 'border-[#e6c65a]' : h ? 'border-[#facc15]/80' : 'border-transparent group-hover/room:border-[#e6c65a]/70'}`} />
                            {/* Room names are drawn over the symbols and pins. */}
                            {showNames && (
                              <span className="absolute inset-0 z-30 flex flex-col items-center justify-center text-center px-1 pointer-events-none"
                                style={{ textShadow: '0 0 2px #000, 0 0 5px #000, 0 1px 3px #000' }}>
                                <span className="font-semibold leading-tight text-[#f3ecd0]" style={{ fontSize: nameSize }}>{m.name || prettyId(m.id)}</span>
                                {(sx > 1 || sy > 1) && (
                                  <span className="text-white/85" style={{ fontSize: Math.round(nameSize * 0.78) }}>{sx}x{sy}</span>
                                )}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  </div>
                  {boardSel && (
                    <div>
                      <PinDetails
                        full
                        key={`${boardSel.room}|${boardSel.marker.key}`}
                        marker={boardSel.marker}
                        mode={oddsMode}
                        family={oddsFamily}
                        floor={floor}
                        onClose={() => { setBoardSel(null); setFocusItem(null); }}
                        onShowInList={() => { const mk = boardSel.marker; setBoardSel(null); showInList(mk, true); }}
                        actions={
                          <button onClick={() => { const r = boardSel.room; setBoardSel(null); openRoom(r); }} className="px-2.5 py-1.5 rounded-lg border border-[#e6c65a]/40 text-[#e6c65a] text-xs hover:bg-[#e6c65a]/10">
                            Open {roomName(boardSel.room)}
                          </button>
                        }
                      />
                    </div>
                  )}
                  </div>
                )}
              </section>
            </>
          )}
          </div>
          </div>
        </>
      )}

      <p className="mt-8 text-[11px] text-white/40 text-center">
        Map data and room images from <a href="https://darkerdb.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-white/70">DarkerDB</a>.
        Blythar Bazaar is a fan site, not affiliated with Ironmace or DarkerDB.
      </p>
    </Shell>
  );
}

// ---------- room viewer with zoom and pan ----------

function RoomView(props: {
  room?: ModuleRow; loading: boolean; error: string | null; onRetry: () => void;
  markers: Marker[]; hitPoints: { x: number; y: number }[]; hitLabel?: string;
  selected: Marker | null; onSelect: (m: Marker | null) => void; isChecked: (m: Marker) => boolean;
  full: boolean; setFull: (v: boolean) => void; onClose: () => void; toolbar: React.ReactNode;
  pinScale: number;
}) {
  const { room, loading, error, markers, hitPoints, selected, onSelect, isChecked, full, setFull } = props;
  // Scale plus top-left offset in px; the image is drawn at (x, y) scaled from its corner.
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const scale = view.s;
  const [aspect, setAspect] = useState<number | null>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number; cx: number; cy: number } | null>(null);
  const moved = useRef(false);
  const start = useRef({ x: 0, y: 0 });

  const bounds = defaultBounds(room?.size_x || 1, room?.size_y || 1);
  const boundsAspect = (bounds.max_y - bounds.min_y) / (bounds.max_x - bounds.min_x); // width / height
  const ratio = aspect || boundsAspect;
  const mismatch = aspect != null && Math.abs(aspect - boundsAspect) > 0.05;

  const clampScale = (s: number) => Math.min(12, Math.max(1, s));
  // Keep the image covering the box, so it can't be dragged off screen.
  const clampView = (v: { s: number; x: number; y: number }) => {
    const el = viewRef.current;
    const w = el?.clientWidth || 0, h = el?.clientHeight || 0;
    return { s: v.s, x: Math.min(0, Math.max(w - w * v.s, v.x)), y: Math.min(0, Math.max(h - h * v.s, v.y)) };
  };
  // Zoom to `next` keeping the point (cx, cy) in screen px still; defaults to the box centre.
  const zoomAt = (next: number, cx?: number, cy?: number) => {
    const el = viewRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
    setView(v => {
      const s = clampScale(next);
      const k = s / v.s;
      return clampView({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
    });
  };
  const zoomBy = (f: number, cx?: number, cy?: number) => {
    const el = viewRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
    setView(v => {
      const s = clampScale(v.s * f);
      const k = s / v.s;
      return clampView({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
    });
  };
  const reset = () => setView({ s: 1, x: 0, y: 0 });
  useEffect(reset, [room?.id]);
  useEffect(() => { setAspect(null); }, [room?.id]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [full, setFull]);

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const onDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;
    start.current = { x: e.clientX, y: e.clientY };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      // Zoom around the point between the two fingers.
      zoomAt(pinch.current.scale * (d / (pinch.current.dist || 1)), (a.x + b.x) / 2, (a.y + b.y) / 2);
      moved.current = true;
      return;
    }
    const dx = next.x - prev.x, dy = next.y - prev.y;
    // Capture only once it's a drag, so a plain click on a symbol still opens it.
    if (!moved.current && Math.hypot(next.x - start.current.x, next.y - start.current.y) > 4) {
      moved.current = true;
      if (scale > 1) (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
    if (scale > 1) setView(v => clampView({ s: v.s, x: v.x + dx, y: v.y + dy }));
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const name = room?.name || prettyId(room?.id);

  return (
    <div className={full ? 'fixed inset-0 z-50 bg-[#07130d] p-2 sm:p-4 flex flex-col' : 'bb-panel rounded-xl border border-[#e6c65a]/25 p-3 sm:p-4'}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h2 className="text-lg font-bold text-[#f3ecd0] w-full sm:w-auto sm:flex-1 min-w-0 truncate" style={{ fontFamily: HEADING }}>{name}</h2>
        <SmallBtn onClick={() => zoomBy(1.4)} label="Zoom in">+</SmallBtn>
        <SmallBtn onClick={() => zoomBy(1 / 1.4)} label="Zoom out">−</SmallBtn>
        <SmallBtn onClick={reset}>Reset view</SmallBtn>
        <SmallBtn onClick={() => setFull(!full)}>{full ? 'Exit full screen' : 'Full screen'}</SmallBtn>
        {props.toolbar}
        <SmallBtn onClick={props.onClose} label="Close room">✕</SmallBtn>
      </div>

      <div className={full ? 'flex-1 min-h-0 flex items-center justify-center' : ''}>
        <div
          ref={viewRef}
          className="relative overflow-hidden rounded-lg bg-black/60 mx-auto select-none"
          style={{
            aspectRatio: String(ratio),
            width: full ? `min(100%, calc((100vh - 120px) * ${ratio}))` : '100%',
            maxWidth: full ? undefined : `min(820px, calc(75vh * ${ratio}))`,
            touchAction: 'none',
            cursor: scale > 1 ? 'grab' : 'default',
          }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onClick={() => { if (!moved.current) onSelect(null); }}
        >
          <div className="absolute inset-0" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${scale})`, transformOrigin: '0 0' }}>
            {room?.image_url && room.has_image !== false ? (
              <img
                src={room.image_url}
                alt={`${name} minimap`}
                draggable={false}
                className="absolute inset-0 w-full h-full"
                onLoad={e => {
                  const i = e.currentTarget;
                  if (i.naturalWidth && i.naturalHeight) setAspect(i.naturalWidth / i.naturalHeight);
                }}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-white/30 text-sm">No room image</div>
            )}

            {hitPoints.map((p, i) => {
              const pos = toPercent(p.x, p.y, bounds);
              return (
                <span
                  key={`hit${i}`}
                  className="absolute rounded-full border-2 border-[#facc15] animate-pulse pointer-events-none"
                  style={{ left: `${pos.left}%`, top: `${pos.top}%`, width: 22 / scale, height: 22 / scale, transform: 'translate(-50%, -50%)', boxShadow: '0 0 8px #facc15' }}
                />
              );
            })}

            {markers.map(m => {
              const pos = toPercent(m.x, m.y, bounds);
              const cat = CATEGORIES.find(c => c.key === m.category)!;
              const sel = selected?.key === m.key;
              const done = isChecked(m);
              // Shrinks a little on screen as you zoom in, down to a minimum size.
              const size = (Math.max(pinFloor(props.pinScale), 18 * props.pinScale / Math.sqrt(scale)) + (sel ? 6 * props.pinScale : 0)) / scale;
              return (
                <button
                  key={m.key}
                  title={`${m.name}${m.note ? ` (${m.note})` : ''}`}
                  aria-label={m.name}
                  onClick={e => { e.stopPropagation(); if (!moved.current) onSelect(m); }}
                  className="absolute flex items-center justify-center"
                  style={{ left: `${pos.left}%`, top: `${pos.top}%`, width: 24 / scale, height: 24 / scale, transform: 'translate(-50%, -50%)' }}
                >
                  <span style={{ filter: sel ? 'drop-shadow(0 0 4px #fff)' : undefined }}>
                    <CatIcon cat={cat.key} size={size} faded={done} ring={sel} />
                  </span>
                </button>
              );
            })}
          </div>

          {loading && <div className="absolute inset-0 flex items-center justify-center bg-black/40"><Loader /></div>}
        </div>
      </div>

      {error && <LoadError compact message={error} onRetry={props.onRetry} />}
      <p className="text-[11px] text-white/40 mt-2">
        Tap a symbol for details. Drag to move when zoomed, pinch or scroll to zoom.
        {hitPoints.length > 0 && props.hitLabel ? ` Gold rings: ${props.hitLabel}.` : ''}
        {mismatch ? ' This room is larger than one tile, so dot positions may be slightly off.' : ''}
      </p>
    </div>
  );
}

// ---------- small pieces ----------

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen p-3 sm:p-8" style={{ fontFamily: "Inter, 'Solmoe KimDaeGeon', system-ui, sans-serif" }}>
      <div className="max-w-[1800px] mx-auto relative z-10">
        <Header />
        {children}
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${active ? 'bg-[#e6c65a]/20 border-[#e6c65a] text-[#f3ecd0]' : 'border-white/15 text-white/70 hover:bg-white/5'}`}
    >
      {children}
    </button>
  );
}

function SmallBtn({ onClick, children, label }: { onClick: () => void; children: React.ReactNode; label?: string }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="min-w-[32px] px-2.5 py-1.5 rounded-lg border border-white/15 text-xs text-[#f3ecd0] hover:bg-white/10">
      {children}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-black/30 px-2.5 py-1.5">
      <div className="text-[10px] text-white/50 uppercase tracking-wide">{label}</div>
      <div className="text-[#f3ecd0] font-semibold">{value}</div>
    </div>
  );
}
