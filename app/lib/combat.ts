// Combat simulator engine: turns a kit payload into a combat profile
// (HP, damage reductions, power bonuses, weapon damage) and computes
// hits-to-kill against monsters or another kit. Reuses the stat curves
// from stats.ts and the kit payload codec from kitPayload.ts.

import { decodeKitPayload, RARITY_CODES } from './kitPayload';
import { fetchItem } from './itemCache';
import { loadSpellCatalog, loadMergeRecipes, wheelsFromPayload, mergedFromWheels, spellParts, looksProjectile, type SpellPart } from './spells';
import {
  feedStat, feedPerkEffect, isPercentAttr,
  physPowerBonus, magicPowerBonus, physDRCurve, magicResistCurve, magicDRCurve,
  baseHealthCurve, actionSpeedCurve, moveSpeedFromAgi, type Attrs,
} from './stats';

/* eslint-disable @typescript-eslint/no-explicit-any */

export type WeaponSlot = {
  slot: string;
  itemId: string;
  name: string;
  icon?: string;
  dmgMin: number;
  dmgMax: number;
  twoHanded?: boolean;
  projectile?: boolean;
};

export type SimSpell = {
  id: string;
  name: string;
  icon?: string;
  tier?: number;
  wheel?: 1 | 2;
  mergedFrom?: string[];   // names of the two base spells
  projectile: boolean;     // from the spell's wording; takes the headshot bonus
  school?: string;
  castTime?: number;       // seconds
  cooldown?: number;       // seconds
  description?: string;
  parts: SpellPart[];
};

export type CombatProfile = {
  label: string;
  classId?: string;
  classIcon?: string;
  skinId?: string;
  gear: Record<string, string>; // armor slot -> full item id, for the 3D model
  hp: number;
  pdr: number;      // physical damage reduction %
  mdr: number;      // magical damage reduction %
  physBonus: number;  // % bonus from physical power + damage mods
  magicBonus: number;
  undeadBonus: number;
  demonBonus: number;
  headshotBonus: number;
  armorPen: number;   // % penetration of target physical DR
  truePhys: number;
  addPhys: number;
  addWeapon: number;
  trueMagic: number;
  addMagic: number;
  gearMagic: number;   // "Magical Damage" on staves, spellbooks, crystal balls
  magicPen: number;    // %
  spells: SimSpell[];  // memorised spells, then merged spells the wheels unlock
  projDR: number;      // projectile damage reduction % (gear)
  headshotDR: number;  // headshot damage reduction % (gear)
  actionSpeed: number;
  moveSpeed: number;
  weapons: WeaponSlot[];
};

export type MonsterProfile = {
  id: string;
  archetype: string;
  name: string;
  grade: string;
  iconUrl?: string;
  modelUrl?: string;
  hp: number;
  physDmg: number;
  mResist: number;
  dr: Record<string, number>;
  characterTypes: string[];
  isUndead: boolean;
  isDemon: boolean;
  physDR: number; // %
  magDR: number;  // %
  projDR: number; // % vs projectile weapons
};

const WEAPON_SLOTS = ['w1main', 'w1off', 'w2main', 'w2off'] as const;
const MAIN_SLOTS = new Set(['w1main', 'w2main']);
const ARMOR_SLOTS = new Set(['head', 'chest', 'hands', 'legs', 'feet', 'back']);

function emptyAttrs(): Attrs {
  return { strength: 0, vigor: 0, agility: 0, dexterity: 0, will: 0, knowledge: 0, resourcefulness: 0, moveSpeedFlat: 0, moveSpeedPenalty: 0, moveSpeedPct: 0, enchant: {} };
}

// Shared caches for the paginated fetchers (classes, perks, skins are small).
let classCache: Promise<any[]> | null = null;
function loadClasses(): Promise<any[]> {
  if (!classCache) {
    classCache = fetch('/api/ddb/v2/classes?limit=50&locale=en').then(r => r.ok ? r.json() : null).then(j => j?.body || []).catch(() => { classCache = null; return []; });
  }
  return classCache;
}
let perkCache: Promise<any[]> | null = null;
function loadPerks(): Promise<any[]> {
  if (!perkCache) {
    perkCache = (async () => {
      const all: any[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 8; i++) {
        const j: any = await fetch(`/api/ddb/v2/perks?limit=200&locale=en${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`).then(r => r.ok ? r.json() : null).catch(() => null);
        const body = j?.body || [];
        all.push(...body);
        cursor = j?.pagination?.next || null;
        if (!cursor || !body.length) break;
      }
      return all;
    })().catch(() => { perkCache = null; return []; });
  }
  return perkCache;
}
let skinCache: Promise<any[]> | null = null;
function loadSkins(): Promise<any[]> {
  if (!skinCache) {
    skinCache = (async () => {
      const all: any[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 8; i++) {
        const j: any = await fetch(`/api/ddb/v2/character_skins?limit=50&locale=en${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`).then(r => r.ok ? r.json() : null).catch(() => null);
        const body = j?.body || [];
        all.push(...body);
        cursor = j?.pagination?.next || null;
        if (!cursor || !body.length) break;
      }
      return all;
    })().catch(() => { skinCache = null; return []; });
  }
  return skinCache;
}

// Aggregate the kit's stats exactly like the builder does, then expose the
// combat-relevant numbers raw (computeStats formats them for display).
export async function loadKitProfile(encoded: string, label?: string): Promise<CombatProfile | null> {
  const payload = decodeKitPayload(encoded);
  if (!payload) return null;
  const [classes, perks, skins] = await Promise.all([loadClasses(), loadPerks(), loadSkins()]);

  const a = emptyAttrs();
  const cls = classes.find(c => c.id === payload.c || c.id === `id.class.${payload.c}`);
  if (cls?.stats) {
    const cs = cls.stats;
    a.baseHealth = typeof cs.base_health === 'number' ? cs.base_health : null;
    a.baseHealthRating = typeof cs.strength === 'number' && typeof cs.vigor === 'number' ? cs.strength * 0.25 + cs.vigor * 0.75 : null;
    for (const [k, v] of Object.entries(cs)) {
      if (k === 'move_speed' || k === 'base_health' || typeof v !== 'number') continue;
      feedStat(a, k, v);
    }
  }
  const skin = skins.find(s => s.id === payload.s || s.id === `id.skin.${payload.s}`);
  if (skin?.modifiers) {
    for (const [k, v] of Object.entries(skin.modifiers)) {
      if (typeof v === 'number') feedStat(a, k, v);
    }
  }

  // Gear: primary attributes + secondary rolls. Weapon slots keep their item
  // detail so the sim can read the weapon_damage roll range.
  const weapons: WeaponSlot[] = [];
  const pieces = Object.entries(payload.k || {}) as [string, { a: string; r: string; rs?: { a: string; v: number }[] }][];
  const details = await Promise.all(
    pieces.map(async ([slot, piece]) => {
      const code = RARITY_CODES[piece.r] || Number(piece.r) || 0;
      if (!code) return { slot, piece, info: null as any };
      try { return { slot, piece, info: await fetchItem(`${piece.a}_${code}`) }; }
      catch { return { slot, piece, info: null as any } };
    })
  );
  for (const { slot, piece, info } of details) {
    for (const at of info?.primary_attributes || []) {
      const slug = String(at.attribute || at.attribute_id || at.name || '');
      const raw = at.min ?? at.value ?? at.minimum ?? at.max ?? 0;
      if (slug && typeof raw === 'number') {
        feedStat(a, slug, isPercentAttr(slug) ? raw / 10 : raw);
        if (slug === 'weapon_damage' && (WEAPON_SLOTS as readonly string[]).includes(slot)) {
          weapons.push({
            slot, itemId: info.id, name: info.name || piece.a.replace(/^id\.item\./, ''),
            icon: info.icon_url, dmgMin: Number(at.min ?? 0), dmgMax: Number(at.max ?? at.min ?? 0),
            twoHanded: info.hand_type === 'two_handed' || info.hand_type === '2h',
            projectile: /bow|crossbow|throwing|sling|pistol|hand_crossbow/i.test(`${info.id} ${info.item_type || ''} ${info.weapon_type || ''}`),
          });
        }
      }
    }
    for (const ra of piece.rs || []) {
      const slug = String(ra.a || '').replace(/^id\.attribute\./, '');
      if (slug && !isNaN(ra.v)) feedStat(a, slug, ra.v);
    }
  }
  for (const pid of payload.p || []) {
    const perk = perks.find(p => p.id === pid || p.id === `id.perk.${pid}`);
    for (const fx of perk?.effects || []) {
      for (const [k, v] of Object.entries(fx)) {
        if (k === 'id' || k === 'duration' || k === 'target_type' || typeof v !== 'number') continue;
        feedPerkEffect(a, k, v);
      }
    }
  }

  // Spells on the kit's wheels, plus any merged spells they unlock
  const spells: SimSpell[] = [];
  const wheels = wheelsFromPayload(payload.sp, payload.sw);
  if (wheels[0].length || wheels[1].length) {
    const catalog = await loadSpellCatalog();
    const byId = (id: string) => catalog.find(sp => sp.id === id);
    const toSim = (sp: any, extra: Partial<SimSpell>): SimSpell => ({
      id: sp.id, name: sp.name, icon: sp.icon_url, tier: sp.tier ?? undefined, school: sp.source_type,
      castTime: typeof sp.casting_time === 'number' ? sp.casting_time : undefined,
      cooldown: typeof sp.cooldown === 'number' ? sp.cooldown : undefined,
      description: sp.description, parts: spellParts(sp), projectile: looksProjectile(sp), ...extra,
    });
    wheels.forEach((w, i) => w.forEach(id => { const sp = byId(id); if (sp) spells.push(toSim(sp, { wheel: (i + 1) as 1 | 2 })); }));
    if (cls?.id && wheels[0].length && wheels[1].length) {
      for (const r of mergedFromWheels(wheels, await loadMergeRecipes(cls.id))) {
        const sp = byId(r.id);
        if (sp) spells.push(toSim(sp, { mergedFrom: r.from.map(id => byId(id)?.name || id) }));
      }
    }
  }

  // --- derive raw combat numbers (mirrors computeStats without formatting) ---
  const ench = a.enchant;
  const attrPct = (k: string) => 1 + (ench[`attr_${k}_pct`] ?? 0) / 100;
  const str = a.strength * attrPct('strength'), vig = a.vigor * attrPct('vigor');
  const agi = a.agility * attrPct('agility'), dex = a.dexterity * attrPct('dexterity');
  const will = a.will * attrPct('will');

  const physPower = str + (ench.physical_power ?? 0);
  const magicPower = will + (ench.magical_power ?? ench.magic_power ?? 0);
  const armorRating = Math.round((ench.armor_rating ?? 0) * (1 + (ench.armor_rating_bonus ?? 0) / 100));
  const magicResist = magicResistCurve(will) + (ench.magic_resistance ?? ench.magical_resistance ?? 0);
  const healthRating = str * 0.25 + vig * 0.75;
  const healthBase = a.baseHealth != null && a.baseHealthRating != null
    ? a.baseHealth + (baseHealthCurve(healthRating) - baseHealthCurve(a.baseHealthRating))
    : baseHealthCurve(healthRating) + 25;
  const hp = Math.round((healthBase + (ench.max_health ?? ench.additional_health ?? 0)) * (1 + (ench.max_health_bonus ?? 0) / 100));
  const actionRating = agi * 0.25 + dex * 0.75;
  const moveSpeedTotal = Math.min(330, (300 + moveSpeedFromAgi(agi) + a.moveSpeedFlat) * (1 + (a.moveSpeedPct + (ench.move_speed_bonus ?? 0)) / 100)) + a.moveSpeedPenalty;

  return {
    label: label || cls?.name || 'Kit',
    classId: cls?.id,
    classIcon: cls?.icon_url,
    skinId: skin?.id,
    gear: Object.fromEntries(details.filter(d => d.info?.id && ARMOR_SLOTS.has(d.slot)).map(d => [d.slot, d.info.id as string])),
    hp,
    pdr: Math.min(65, physDRCurve(armorRating) + (ench.physical_damage_reduction_bonus ?? 0) + (ench.physical_damage_reduction ?? 0)),
    mdr: Math.min(65, magicDRCurve(magicResist) + (ench.magical_damage_reduction_bonus ?? 0) + (ench.magical_damage_reduction ?? 0)),
    physBonus: physPowerBonus(physPower) + (ench.physical_power_bonus ?? 0) + (ench.physical_damage_bonus ?? 0),
    magicBonus: magicPowerBonus(magicPower) + (ench.magic_power_bonus ?? 0) + (ench.magical_power_bonus ?? 0) + (ench.magical_damage_bonus ?? 0),
    undeadBonus: ench.undead_damage_bonus ?? 0,
    demonBonus: ench.demon_damage_bonus ?? 0,
    headshotBonus: ench.headshot_damage_bonus ?? 0,
    armorPen: ench.armor_penetration ?? 0,
    truePhys: ench.true_physical_damage ?? 0,
    addPhys: ench.additional_physical_damage ?? 0,
    addWeapon: ench.additional_weapon_damage ?? 0,
    trueMagic: ench.true_magical_damage ?? 0,
    addMagic: ench.additional_magical_damage ?? 0,
    gearMagic: ench.magical_damage ?? 0,
    // weapon_magic_penetration is stored x10 like other item percentages (Spellbook 50 = 5%)
    magicPen: (ench.magic_penetration ?? 0) + (ench.magical_penetration ?? 0) + (ench.weapon_magic_penetration ?? 0) / 10,
    spells,
    projDR: ench.projectile_damage_reduction ?? 0,
    headshotDR: ench.headshot_damage_reduction ?? 0,
    actionSpeed: actionSpeedCurve(actionRating) + (ench.action_speed ?? 0),
    moveSpeed: moveSpeedTotal,
    weapons: weapons.filter(w => MAIN_SLOTS.has(w.slot) || w.dmgMin > 0).sort((x, y) => (MAIN_SLOTS.has(x.slot) ? 0 : 1) - (MAIN_SLOTS.has(y.slot) ? 0 : 1)),
  };
}

// ---------- monsters ----------

let monsterCache: Promise<MonsterProfile[]> | null = null;
export function loadMonsters(): Promise<MonsterProfile[]> {
  if (!monsterCache) {
    monsterCache = (async () => {
      const all: MonsterProfile[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 15; i++) {
        const j: any = await fetch(`/api/ddb/v2/monsters?limit=50&locale=en${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`).then(r => r.ok ? r.json() : null).catch(() => null);
        const body = j?.body || [];
        for (const m of body) {
          const dr = m.damage_reductions || {};
          const types: string[] = m.character_types || [];
          all.push({
            id: m.id, archetype: m.archetype || '', name: m.name || m.id, grade: m.grade_type || 'common',
            iconUrl: m.icon_url,
            modelUrl: m.model_url || undefined,
            hp: Number(m.max_health) || 0,
            physDmg: Number(m.physical_damage) || 0,
            mResist: Number(m.magic_resistance) || 0,
            dr,
            characterTypes: types,
            isUndead: types.some(t => /undead|skeleton|ghost|spectral|wraith|lich|zombie|mummy|soul/i.test(t)),
            isDemon: types.some(t => /demon|demonic|hell/i.test(t)),
            physDR: (dr.physical_reduction_mod ?? dr.physical_reduction ?? dr.physical_absolute_reduction ?? 0) / 10,
            magDR: (dr.magical_reduction_mod ?? dr.magical_reduction ?? dr.magical_absolute_reduction ?? 0) / 10,
            projDR: (dr.projectile_reduction_mod ?? 0) / 10,
          });
        }
        cursor = j?.pagination?.next || null;
        if (!cursor || !body.length) break;
      }
      return all;
    })().catch(() => { monsterCache = null; return []; });
  }
  return monsterCache;
}

// ---------- sim math ----------
// Follows the Damage page of the Dark and Darker wiki
// (darkanddarker.wiki.spellsandguns.com/Damage, read 2026-12-19):
//   (((weapon x combo x hit zone... ) + gear weapon dmg) x (1 + power bonus) + additional dmg)
//   x hit location x (1 + race bonus) x (1 - DR x (1 - pen)) x (1 - projectile reduction) + true dmg
// Combo and impact-zone multipliers are per weapon and not in the API data,
// so the combo multiplier is a user input (default 1).

export type HitZone = 'head' | 'body' | 'arms' | 'hands' | 'legs' | 'feet';
export const ZONE_MULT: Record<HitZone, number> = { head: 1.5, body: 1, arms: 0.8, hands: 0.7, legs: 0.6, feet: 0.5 };
export const HEADSHOT_CAP = 1.8; // wiki: headshot multiplier currently capped at 1.8x

export type SwingOpts = {
  zone: HitZone;
  vsUndead?: boolean;
  vsDemon?: boolean;
  projRed?: number;      // target projectile reduction % (projectile weapons only)
  headshotDR?: number;   // target headshot damage reduction %
  combo?: number;        // combo multiplier, 1 = first swing
};

export type SwingBreakdown = {
  core: number;          // weapon x combo + gear weapon damage
  powered: number;       // x (1 + power bonus) + additional physical
  zoneMult: number;
  raceMult: number;
  drAfterPen: number;    // %
  projMult: number;
  trueDmg: number;
  total: number;
};

export function hitLocationMult(att: CombatProfile, zone: HitZone, headshotDR = 0): number {
  if (zone !== 'head') return ZONE_MULT[zone];
  return Math.max(0, Math.min(HEADSHOT_CAP, ZONE_MULT.head + att.headshotBonus / 100) - headshotDR / 100);
}

// One physical weapon hit against a target's physical DR, with each step kept.
export function swingBreakdown(att: CombatProfile, weaponDmg: number, targetPhysDR: number, o: SwingOpts): SwingBreakdown {
  const core = weaponDmg * (o.combo ?? 1) + att.addWeapon;
  const powered = core * (1 + att.physBonus / 100) + att.addPhys;
  const zoneMult = hitLocationMult(att, o.zone, o.headshotDR ?? 0);
  const raceMult = 1 + ((o.vsUndead ? att.undeadBonus : 0) + (o.vsDemon ? att.demonBonus : 0)) / 100;
  // Penetration scales positive DR down but never below 0; negative DR is left as is.
  const pen = Math.max(0, Math.min(100, att.armorPen));
  const drAfterPen = targetPhysDR > 0 ? targetPhysDR * (1 - pen / 100) : targetPhysDR;
  const projMult = 1 - Math.min(100, Math.max(0, o.projRed ?? 0)) / 100;
  const total = Math.max(0, powered * zoneMult * raceMult * (1 - drAfterPen / 100) * projMult) + att.truePhys;
  return { core, powered, zoneMult, raceMult, drAfterPen, projMult, trueDmg: att.truePhys, total };
}

export function swingDamage(att: CombatProfile, weaponDmg: number, targetPhysDR: number, o: SwingOpts): number {
  return swingBreakdown(att, weaponDmg, targetPhysDR, o).total;
}

export function hitsToKill(targetHp: number, dmgPerHit: number): number {
  if (dmgPerHit <= 0 || targetHp <= 0) return 0;
  return Math.ceil(targetHp / dmgPerHit);
}

// Rough swing cadence: ~1 swing/sec at 0% action speed, faster with action
// speed. Real combos vary per weapon — treat this as a soft estimate.
export function estFightSeconds(hits: number, actionSpeedPct: number): number {
  return Math.round(hits * 100 / (100 + Math.max(-60, actionSpeedPct)) * 10) / 10;
}

// Weapon damage roll that cuts the hits-to-kill by one (breakpoint hint).
export function nextBreakpoint(att: CombatProfile, curDmg: number, targetHp: number, targetPhysDR: number, o: SwingOpts, maxDmg?: number): number | null {
  const hits = hitsToKill(targetHp, swingDamage(att, curDmg, targetPhysDR, o));
  if (hits <= 1) return null;
  // brute-force the smallest roll that drops the count
  const hi = Math.max(curDmg + 30, maxDmg ?? curDmg + 30);
  for (let d = curDmg + 1; d <= hi; d++) {
    if (hitsToKill(targetHp, swingDamage(att, d, targetPhysDR, o)) < hits) return d;
  }
  return null;
}
