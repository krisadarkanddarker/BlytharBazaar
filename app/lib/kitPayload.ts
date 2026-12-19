// Kit payload codec shared by the Kit Builder and Community Kits.
// Payloads are URI-encoded JSON: { c: classId, s: skinId, p: perkIds, k: {slot: {a, r, rs}}, sk, sp, sw, b }.
// sp is every memorised spell (flat, for older readers); sw splits them into the two spell wheels.

export const RARITY_CODES: Record<string, number> = {
  poor: 1001, common: 2001, uncommon: 3001, rare: 4001,
  epic: 5001, legendary: 6001, unique: 7001, artifact: 8001,
};

export interface KitPiecePayload { a: string; r: string; rs?: { a: string; v: number }[] }
export interface KitPayload {
  c: string; s?: string; p: string[];
  k: Record<string, KitPiecePayload>;
  sk?: string[]; sp?: string[]; sw?: [string[], string[]]; b?: { a: string; r: string; q: number }[];
}

export function kitPieceItemId(a: string, r: string): string {
  return `${a}_${RARITY_CODES[r] || 1001}`;
}

// Gear map for CharacterViewer: armor slot -> DarkerDB item id
export function kitGearFromPayload(k: Record<string, KitPiecePayload> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const slot of ['head', 'chest', 'hands', 'legs', 'feet', 'back']) {
    const p = k?.[slot];
    if (p?.a && p?.r) out[slot] = kitPieceItemId(p.a, p.r);
  }
  return out;
}

export function encodeKitPayload(cls: string, skin: string, pickedPerks: string[], kit: Record<string, { archetype: string; rarity: string; rolls: { attribute_id: string; value: number }[] }>, skills: string[] = [], spells: string[] = [], bag: { archetype: string; rarity: string; qty: number }[] = [], wheels?: [string[], string[]]) {
  const payload: any = { c: cls, s: skin, p: pickedPerks };
  if (bag.length) payload.b = bag.map(e => ({ a: e.archetype, r: e.rarity, q: e.qty }));
  if (skills.length) payload.sk = skills;
  if (spells.length) payload.sp = spells;
  if (spells.length && wheels) payload.sw = wheels;
  payload.k = Object.fromEntries(
    Object.entries(kit).map(([slot, piece]) => [
      slot,
      { a: piece.archetype, r: piece.rarity, rs: piece.rolls.map(r => ({ a: r.attribute_id, v: r.value })) },
    ])
  );
  return encodeURIComponent(JSON.stringify(payload));
}

export function decodeKitPayload(encoded: string): KitPayload | null {
  try {
    const p = JSON.parse(decodeURIComponent(encoded));
    return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
  } catch { return null; }
}
