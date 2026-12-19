// Spell helpers shared by the Kit Builder and the Combat Sim:
// the spell catalog, spell wheels (one per Spell Memory / Sorcery skill),
// Sorcerer merged spells, and per-cast magical damage.
//
// Sources (checked 2026-12-19):
// - DarkerDB: memory skills are id.skill.spell_memory1/2 (Wizard, Cleric,
//   Warlock, Druid) and id.skill.sorcery1/2 (Sorcerer). Merged spells have
//   is_composite = true and list their two base spells in made_from (detail
//   endpoint only). Damage sits in abilities[].effects[] as
//   exec_magical_damage_base with exec_attribute_bonus_ratio (1000 = 100%).
// - Wiki Spells page: each memory skill gives its own spell wheel; memory
//   cost = spell tier, checked against one Memory Capacity figure.
// - Wiki Damage page: magical damage order of operations (see spellHit).

/* eslint-disable @typescript-eslint/no-explicit-any */

export type Wheels = [string[], string[]];

const slugOf = (id: string) => String(id || '').split('.').pop() || '';

// A spell belongs to a class when any allowed_classes entry ends in the
// class slug (merged Sorcerer spells use id.player_character.sorcerer).
export function spellForClass(sp: any, classId: string): boolean {
  const want = slugOf(classId);
  return !!want && (sp?.allowed_classes || []).some((c: string) => slugOf(c) === want);
}

export function isMemorySkill(sk: any): boolean {
  return /^id\.skill\.(spell_memory|sorcery)\d$/.test(String(sk?.id || ''));
}

// Wheel I and II, in the class's own skill order.
export function memorySkills(classSkills: any[]): any[] {
  return classSkills.filter(isMemorySkill)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    .slice(0, 2);
}

// Old kits only have a flat spell list: it all goes on wheel I.
export function wheelsFromPayload(sp?: unknown, sw?: unknown): Wheels {
  if (Array.isArray(sw) && sw.length === 2 && sw.every(Array.isArray)) {
    return [sw[0].filter((x: any) => typeof x === 'string'), sw[1].filter((x: any) => typeof x === 'string')];
  }
  return [Array.isArray(sp) ? sp.filter((x: any) => typeof x === 'string') : [], []];
}

let catalog: Promise<any[]> | null = null;
export function loadSpellCatalog(): Promise<any[]> {
  if (!catalog) {
    catalog = (async () => {
      const all: any[] = [];
      let cursor = '';
      for (let i = 0; i < 10; i++) {
        const r = await fetch(`/api/ddb/v2/spells?locale=en&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        const d = r.ok ? await r.json() : null;
        if (!d?.body?.length) break;
        all.push(...d.body);
        cursor = d.pagination?.next || '';
        if (!cursor) break;
      }
      if (!all.length) throw new Error('no spells');
      return all;
    })().catch(() => { catalog = null; return []; });
  }
  return catalog;
}

export type MergeRecipe = { id: string; from: [string, string] };
const recipeCache = new Map<string, Promise<MergeRecipe[]>>();

// Merge recipes for a class, read from each merged spell's made_from.
export function loadMergeRecipes(classId: string): Promise<MergeRecipe[]> {
  const key = slugOf(classId);
  if (!recipeCache.has(key)) {
    recipeCache.set(key, loadSpellCatalog().then(async all => {
      const composites = all.filter(sp => sp.is_composite && spellForClass(sp, classId));
      const rows = await Promise.all(composites.map(async sp => {
        try {
          const r = await fetch(`/api/ddb/v2/spells/${encodeURIComponent(sp.id)}?locale=en`);
          const d = r.ok ? await r.json() : null;
          const from = (d?.body?.made_from || []).map((m: any) => m?.id).filter(Boolean);
          return from.length === 2 ? { id: sp.id, from: [from[0], from[1]] as [string, string] } : null;
        } catch { return null; }
      }));
      const out = rows.filter(Boolean) as MergeRecipe[];
      if (composites.length && !out.length) recipeCache.delete(key);
      return out;
    }));
  }
  return recipeCache.get(key)!;
}

// A merge is available only with one base spell on each wheel.
export function mergedFromWheels(wheels: Wheels, recipes: MergeRecipe[]): MergeRecipe[] {
  const [a, b] = wheels;
  return recipes.filter(r => (a.includes(r.from[0]) && b.includes(r.from[1])) || (a.includes(r.from[1]) && b.includes(r.from[0])));
}

// Merges whose two base spells are memorised but share a wheel.
export function sameWheelMerges(wheels: Wheels, recipes: MergeRecipe[]): MergeRecipe[] {
  return recipes.filter(r => wheels.some(w => w.includes(r.from[0]) && w.includes(r.from[1])));
}

// ---- damage ----

export type SpellPart = {
  label: string;
  base: number;      // exec_magical_damage_base
  ratio: number;     // attribute bonus ratio, 1 = 100%
  duration?: number; // seconds, for damage over time
};

export function spellParts(sp: any): SpellPart[] {
  const parts: SpellPart[] = [];
  for (const ab of sp?.abilities || []) {
    for (const fx of ab?.effects || []) {
      const base = Number(fx?.exec_magical_damage_base);
      if (!isFinite(base) || base <= 0) continue;
      const ratio = isFinite(Number(fx?.exec_attribute_bonus_ratio)) ? Number(fx.exec_attribute_bonus_ratio) / 1000 : 1;
      const duration = Number(fx?.duration) > 0 ? Number(fx.duration) / 1000 : undefined;
      parts.push({ label: '', base, ratio, duration });
    }
  }
  let hit = 0, dot = 0;
  for (const p of parts) p.label = p.duration ? `Over time ${++dot}` : `Hit ${++hit}`;
  if (hit === 1) parts.forEach(p => { if (p.label === 'Hit 1') p.label = 'Hit'; });
  if (dot === 1) parts.forEach(p => { if (p.label === 'Over time 1') p.label = 'Over time'; });
  return parts;
}

export type SpellCaster = {
  magicBonus: number;  // %
  gearMagic: number;   // "Magical Damage" on staves, spellbooks, crystal balls
  addMagic: number;
  trueMagic: number;
  magicPen: number;    // %
  undeadBonus: number;
  demonBonus: number;
};

export type SpellHit = {
  core: number;
  powered: number;
  locMult: number;
  raceMult: number;
  drAfterPen: number;
  trueDmg: number;
  total: number;
};

// Projectile spells take the headshot bonus. DarkerDB has no projectile flag,
// so this reads the spell's own wording; the sim lets you change it.
export function looksProjectile(sp: any): boolean {
  return /\b(launch|launches|shoot|shoots|hurl|hurls|projectile|projectiles)\b/i.test(String(sp?.description || ''));
}

// Wiki Damage page, magical terms in order: (base + gear magical damage)
// x (1 + power bonus x scaling) + additional magical x scaling, x hit
// location, x race bonus, x (1 - target magical DR after penetration),
// + true magical x scaling. Hit location (locMult) is only passed for a
// projectile spell's direct hit: area and over-time damage ignore it.
export function spellHit(c: SpellCaster, part: SpellPart, targetMdr: number, o: { vsUndead?: boolean; vsDemon?: boolean; locMult?: number }): SpellHit {
  const core = part.base + c.gearMagic;
  const powered = core * (1 + (c.magicBonus / 100) * part.ratio) + c.addMagic * part.ratio;
  const locMult = o.locMult ?? 1;
  const raceMult = 1 + ((o.vsUndead ? c.undeadBonus : 0) + (o.vsDemon ? c.demonBonus : 0)) / 100;
  const pen = Math.max(0, Math.min(100, c.magicPen));
  const drAfterPen = targetMdr > 0 ? targetMdr * (1 - pen / 100) : targetMdr;
  const trueDmg = c.trueMagic * part.ratio;
  const total = Math.max(0, powered * locMult * raceMult * (1 - drAfterPen / 100)) + trueDmg;
  return { core, powered, locMult, raceMult, drAfterPen, trueDmg, total };
}
