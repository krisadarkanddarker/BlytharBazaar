// Hand-off between the Combat Sim and its kit picker pages
// (/sim/saved-kits and /community-kits?pick=...). The picker stores the
// chosen kit here and sends the browser back to /sim, which applies it.
// The sim keeps its own selections in SIM_STATE_KEY so a trip to a picker
// page doesn't lose the other side's kit or the chosen monster.

export type SimSide = 'atk' | 'def';
export const SIM_PICK_KEY = 'bb_sim_pick';
export const SIM_STATE_KEY = 'bb_sim_state';

export function parseSimSide(v: string | null): SimSide | null {
  return v === 'atk' || v === 'def' ? v : null;
}

export function sendKitToSim(side: SimSide, encoded: string, label: string, source: 'builder' | 'community') {
  try { sessionStorage.setItem(SIM_PICK_KEY, JSON.stringify({ side, encoded, label, source })); } catch { /* ignore */ }
  window.location.href = '/sim';
}
