// Shared "is the page scrolling right now?" signal. While the wheel moves rows under a parked cursor,
// browsers fire mouseenter on every row that passes; hover popups + their fetches must ignore that.
let scrolling = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('scroll', () => {
    if (!scrolling) { scrolling = true; listeners.forEach(fn => fn()); }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { scrolling = false; }, 140);
  }, { passive: true, capture: true }); // capture: also sees scrolling inside inner scroll boxes
}

export function isScrolling() { return scrolling; }

/** Run fn when scrolling starts (e.g. to hide a popup). Returns an unsubscribe function. */
export function onScrollStart(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
