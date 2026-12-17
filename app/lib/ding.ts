// Tiny Web Audio chime for watchlist target hits. Browsers require a user
// gesture before audio can play, so primeAudio() should be called from a
// click/pointer handler (the sound toggle does this).
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}

export function primeAudio() { audio(); }

export function playWatchDing() {
  const ac = audio();
  if (!ac || ac.state !== 'running') return;
  try {
    const t = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(987.77, t); // B5
    o.frequency.setValueAtTime(1318.51, t + 0.12); // E6
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g);
    g.connect(ac.destination);
    o.start(t);
    o.stop(t + 0.5);
  } catch { /* audio unavailable */ }
}
