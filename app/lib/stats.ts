// Dark and Darker stat engine — attribute → derived stat conversion curves.
// Curves are piecewise-linear through the documented breakpoints (x = rating, y = stat value).

const curve = (pts: [number, number][]) => (x: number): number => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      return y0 + (x - x0) * (y1 - y0) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
};

// Attribute-driven curves
// Physical Power Bonus (wiki Stats chart from game data, Patch 6.13 Hotfix 135): 0.5% per point from 50 to 100
export const physPowerBonus = curve([[0, -80], [5, -30], [7, -20], [11, -8], [15, 0], [50, 35], [100, 60]]);
// Magic Power Bonus has its own curve (wiki Stats, Magic Power Bonus chart from game data, Patch 6.13 Hotfix 135)
export const magicPowerBonus = curve([[0, -90], [1, -90], [5, -50], [15, 0], [25, 30], [40, 60], [50, 70], [100, 95]]);
export const moveSpeedFromAgi = curve([[0, -10], [10, -5], [15, 0], [75, 36], [100, 43.5]]);
export const baseHealthCurve = curve([[0, 70], [15, 100], [21, 110.5], [44, 145], [48, 150], [64, 166], [100, 184]]);
export const actionSpeedCurve = curve([[0, -38], [10, -8], [13, -2], [15, 0], [33, 22.5], [45, 34.5], [49, 37.5], [100, 63]]);
export const regInteractCurve = curve([[0, -26], [7, -12], [15, 0], [20, 28], [25, 52], [30, 72], [35, 88], [40, 100], [45, 108], [100, 152]]);
export const spellCastCurve = curve([[0, -60], [5, -35], [10, -15], [15, 0], [25, 21], [40, 51], [100, 111]]);
// Memory Capacity = Knowledge, one for one (wiki Stats chart from game data, Patch 6.13 Hotfix 135).
// The old Knowledge - 6 rule only survives in the wiki's worked example and bonus table.
export const memoryCapCurve = curve([[0, 0], [100, 100]]);
export const memoryRecoveryCurve = curve([[0, 43], [28, 85], [35, 120], [84, 218], [85, 219], [86, 222], [100, 250]]);
export const magicResistCurve = curve([[0, -20], [5, 0], [15, 30], [33, 102], [48, 147], [58, 167], [100, 209]]);
export const magicDRCurve = curve([[-300, -595], [-15, -25], [8, -2], [18, 3], [33, 9], [53, 15], [85, 23], [280, 62], [340, 71], [430, 80], [500, 83.5]]);
export const buffDurCurve = curve([[0, -80], [5, -30], [7, -20], [11, -8], [15, 0], [50, 35], [100, 60]]);
export const debuffDurCurve = curve([
  [0, 400], [1, 233.3], [2, 150], [3, 100], [4, 66.7], [5, 42.9], [6, 33.3], [7, 25],
  [8, 20.5], [9, 16.3], [10, 12.4], [11, 8.7], [12, 6.4], [14, 2], [15, 0], [17, -2],
  [19, -3.8], [20, -4.8], [21, -5.7], [22, -6.5], [24, -8.3], [29, -12.3], [30, -13],
  [31, -13.8], [32, -14.5], [33, -15.3], [36, -17.4], [37, -18], [39, -19.4], [41, -20.6],
  [42, -21.3], [46, -23.7], [47, -24.2], [49, -25.4], [50, -25.9], [52, -26.5], [53, -26.7],
  [55, -27.3], [56, -27.5], [58, -28.1], [59, -28.3], [60, -28.6], [61, -28.8], [62, -29.1],
  [63, -29.3], [64, -29.6], [65, -29.8], [66, -30.1], [67, -30.3], [68, -30.6], [70, -31],
  [71, -31.3], [73, -31.7], [74, -32], [76, -32.4], [77, -32.7], [80, -33.3], [81, -33.6],
  [86, -34.6], [87, -34.9], [100, -37.5],
]);
export const magicInteractCurve = curve([[0, -75], [15, 0], [25, 70], [35, 120], [84, 218], [85, 219], [86, 222], [100, 250]]);
export const cooldownCurve = curve([[0, -30], [20, 10], [50, 40], [100, 65]]);
export const persuasivenessCurve = curve([[0, 0], [15, 15], [100, 57.5]]);
export const manualDexCurve = curve([[0, -15], [15, 0], [23, 24], [31, 40], [37, 46], [45, 50], [95, 55], [100, 55]]);
export const equipSpeedCurve = curve([[0, -95], [1, -95], [2, -91], [15, 0], [35, 100], [70, 170], [100, 200]]);
export const healthRecoveryCurve = curve([[0, -55], [5, -30], [15, 0], [25, 70], [35, 120], [84, 218], [85, 219], [86, 222], [100, 250]]);
export const physDRCurve = curve([
  [-300, -614.8], [-12, -38.8], [-4, -26.8], [6, -14.8], [12, -7], [20, 4.2],
  [75, 12.45], [95, 15.55], [115, 18.55], [135, 21.45], [155, 24.25], [175, 26.95],
  [195, 29.55], [215, 32.05], [235, 34.45], [255, 36.75], [275, 38.95], [295, 41.05],
  [315, 43.05], [335, 44.95], [355, 46.75], [375, 48.45], [395, 50.05], [415, 51.55],
  [435, 52.95], [455, 54.25], [475, 55.45], [495, 56.55], [600, 61.8],
]);

export interface Attrs {
  strength: number; vigor: number; agility: number; dexterity: number;
  will: number; knowledge: number; resourcefulness: number;
  moveSpeedFlat: number;      // positive move speed (rolls, bonuses)
  moveSpeedPenalty: number;   // negative move speed (armor debuffs)
  moveSpeedPct: number;       // move_speed_bonus rolls
  enchant: Record<string, number>; // flat enchantment stats keyed by slug
  baseHealth?: number | null;        // class base health (DarkerDB classes.stats.base_health)
  baseHealthRating?: number | null;  // health rating of the class's own base attributes
}

export const ATTR_KEYS = ['strength', 'vigor', 'agility', 'dexterity', 'will', 'knowledge', 'resourcefulness'] as const;

// Item primary_attributes store percentage stats ×10 (armor_penetration 20 = 2.0%).
// This set covers the percent-valued attributes; flat stats like move_speed/armor_rating stay raw.
const PERCENT_ATTRS = new Set([
  'armor_penetration', 'magic_penetration', 'magical_penetration',
  'headshot_damage_reduction', 'projectile_damage_reduction',
  'physical_damage_reduction', 'magical_damage_reduction',
  'undead_damage_reduction', 'demon_damage_reduction',
  'headshot_damage_bonus', 'physical_damage_bonus', 'magical_damage_bonus',
  'physical_power_bonus', 'magic_power_bonus', 'magical_power_bonus',
  'undead_damage_bonus', 'demon_damage_bonus',
  'action_speed', 'item_equip_speed', 'spell_casting_speed',
  'regular_interaction_speed', 'magical_interaction_speed', 'move_speed_bonus',
  'buff_duration_bonus', 'debuff_duration_reduction', 'debuff_duration_bonus',
  'cooldown_reduction', 'cooldown_reduction_bonus', 'utility_effectiveness',
  'physical_healing_bonus', 'magical_healing_bonus', 'health_recovery_bonus',
  'memory_capacity_bonus', 'spell_recovery_bonus',
]);
export const isPercentAttr = (slug: string) => PERCENT_ATTRS.has(slug.toLowerCase().replace(/^(primary_|secondary_|effect_)/, ''));

// Map a gear stat slug into the Attrs bucket it feeds
export function feedStat(a: Attrs, slug: string, value: number) {
  slug = slug.toLowerCase().replace(/^(primary_|secondary_|effect_)/, '');
  if ((ATTR_KEYS as readonly string[]).includes(slug)) { (a as any)[slug] += value; return; }
  if (slug === 'all_attributes' || slug === 'additional_all_attributes') { for (const k of ATTR_KEYS) (a as any)[k] += value; return; }
  if (slug === 'additional_move_speed' || slug === 'move_speed') { if (value < 0) a.moveSpeedPenalty += value; else a.moveSpeedFlat += value; return; }
  if (slug === 'move_speed_bonus' || slug === 'move_speed_multiplier') { a.moveSpeedPct += value; return; }
  a.enchant[slug] = (a.enchant[slug] || 0) + value;
}

// Perk effect modifiers use different keys than gear stats.
// `foo_mod` values are tenths of a percent (Robust: max_health_mod 100 → +10%).
// `foo_base`/`foo_add`/bare stat names are flat values.
// `<attr>_mod` is a percent multiplier on that attribute (Final = attr × (1 + %)).

// Percent-valued modifiers → enchant bonus keys (value / 10 = percent)
const PERK_PCT_MAP: Record<string, string> = {
  max_health_mod: 'max_health_bonus',
  item_armor_rating_mod: 'armor_rating_bonus',
  physical_power_mod: 'physical_power_bonus',
  magical_power_mod: 'magic_power_bonus',
  physical_damage_mod: 'physical_power_bonus',
  magical_damage_mod: 'magic_power_bonus',
  action_speed_mod: 'action_speed',
  action_speed: 'action_speed',
  item_equip_speed: 'item_equip_speed',
  spell_casting_speed_mod: 'spell_casting_speed',
  spell_casting_speed: 'spell_casting_speed',
  regular_interaction_speed: 'regular_interaction_speed',
  move_speed_mod: 'move_speed_bonus',
  move_speed_armor_penalty_mod: 'move_speed_bonus',
  health_recovery_mod: 'health_recovery_bonus',
  memory_recovery_mod: 'spell_recovery_bonus',
  buff_duration_mod: 'buff_duration_bonus',
  debuff_duration_mod: 'debuff_duration_reduction',
  cooldown_reduction_mod: 'cooldown_reduction',
  utility_effectiveness_mod: 'utility_effectiveness',
  headshot_damage_mod: 'headshot_damage_bonus',
  armor_penetration: 'armor_penetration',
  magic_penetration: 'magic_penetration',
  magical_penetration: 'magic_penetration',
  projectile_reduction_mod: 'projectile_damage_reduction',
  magical_reduction: 'magical_damage_reduction_bonus',
  physical_reduction: 'physical_damage_reduction_bonus',
  magical_absolute_reduction: 'magical_damage_reduction_bonus',
  physical_absolute_reduction: 'physical_damage_reduction_bonus',
  undead_damage_mod: 'undead_damage_bonus',
  demon_damage_mod: 'demon_damage_bonus',
  undead_reduction_mod: 'undead_damage_reduction',
  demon_reduction_mod: 'demon_damage_reduction',
  magical_heal_mod: 'magical_healing_bonus',
  max_spell_count_mod: 'max_spell_count',
};
// Elemental magic reductions (Antimagic etc.) → magical DR bonus
for (const el of ['air', 'arcane', 'dark', 'earth', 'evil', 'fire', 'ice', 'light', 'lightning', 'spirit']) {
  PERK_PCT_MAP[`${el}_magical_reduction`] = 'magical_damage_reduction_bonus';
}
// Elemental magic damage mods (Fire Mastery etc.) → magic power bonus
for (const el of ['air', 'arcane', 'dark', 'divine', 'fire', 'lightning']) {
  PERK_PCT_MAP[`magical_${el}_damage_mod`] = 'magic_power_bonus';
}

// Flat-valued modifiers → enchant/stat keys (value as-is)
const PERK_FLAT_MAP: Record<string, string> = {
  magical_heal_base: 'magical_healing',
  physical_heal_base: 'physical_healing',
  max_health_base: 'max_health',
  armor_rating_base: 'armor_rating',
  armor_rating: 'armor_rating',
  magic_resistance_base: 'magic_resistance',
  magic_resistance: 'magic_resistance',
  magical_power: 'magical_power',
  move_speed_add: 'additional_move_speed',
  move_speed_base: 'additional_move_speed',
  memory_capacity_add: 'add_memory_capacity',
  luck: 'luck',
  physical_damage_weapon: 'weapon_damage',
  magical_damage_weapon: 'weapon_damage',
  physical_damage_true: 'true_physical_damage',
  impact_power: 'impact_power',
  impact_resistance: 'impact_resistance',
  physical_backstab_power: 'physical_backstab_power',
  ammo_count_mod: 'ammo_count',
};

export function feedPerkEffect(a: Attrs, key: string, value: number) {
  const k = key.toLowerCase();
  // <attribute>_mod — percent multiplier on the attribute itself
  const attrMatch = k.match(/^(strength|vigor|agility|dexterity|will|knowledge|resourcefulness)_mod$/);
  if (attrMatch) { a.enchant[`attr_${attrMatch[1]}_pct`] = (a.enchant[`attr_${attrMatch[1]}_pct`] || 0) + value / 10; return; }
  // <attribute>_base — flat attribute points
  const attrBase = k.match(/^(strength|vigor|agility|dexterity|will|knowledge|resourcefulness)_base$/);
  if (attrBase) { (a as any)[attrBase[1]] += value; return; }
  if (PERK_PCT_MAP[k]) { a.enchant[PERK_PCT_MAP[k]] = (a.enchant[PERK_PCT_MAP[k]] || 0) + value / 10; return; }
  if (PERK_FLAT_MAP[k]) { a.enchant[PERK_FLAT_MAP[k]] = (a.enchant[PERK_FLAT_MAP[k]] || 0) + value; return; }
}

export interface StatRow { label: string; value: string; sub?: { label: string; value: string }[] }

const pct = (v: number) => `${Math.round(v * 10) / 10}%`;

export function computeStats(a: Attrs): { title: string; rows: StatRow[] }[] {
  const ench = a.enchant;
  // Apply attribute % multipliers (e.g. perk *_mod on attributes)
  const attrPct = (k: string) => 1 + (ench[`attr_${k}_pct`] ?? 0) / 100;
  const str = a.strength * attrPct('strength'), vig = a.vigor * attrPct('vigor');
  const agi = a.agility * attrPct('agility'), dex = a.dexterity * attrPct('dexterity');
  const will = a.will * attrPct('will'), kno = a.knowledge * attrPct('knowledge'), res = a.resourcefulness * attrPct('resourcefulness');

  const physPower = str + (ench.physical_power ?? 0);
  const magicPower = will + (ench.magical_power ?? ench.magic_power ?? 0);
  const armorRating = Math.round((ench.armor_rating ?? 0) * (1 + (ench.armor_rating_bonus ?? 0) / 100));
  const magicResist = magicResistCurve(will) + (ench.magic_resistance ?? ench.magical_resistance ?? 0);
  const healthRating = str * 0.25 + vig * 0.75;
  const actionRating = agi * 0.25 + dex * 0.75;
  const interactRating = dex * 0.25 + res * 0.75;
  // Health anchors to the class's real base_health when known; attribute-driven
  // HP above/below the class's own base attributes shifts it via the curve.
  const healthBase = a.baseHealth != null && a.baseHealthRating != null
    ? a.baseHealth + (baseHealthCurve(healthRating) - baseHealthCurve(a.baseHealthRating))
    : baseHealthCurve(healthRating) + 25;
  const baseHealth = (healthBase + (ench.max_health ?? ench.additional_health ?? 0)) * (1 + (ench.max_health_bonus ?? 0) / 100);
  // Cap positive move speed at 330, then apply gear penalties so debuffs always subtract
  const moveSpeedTotal = Math.min(330, (300 + moveSpeedFromAgi(agi) + a.moveSpeedFlat) * (1 + (a.moveSpeedPct + (ench.move_speed_bonus ?? 0)) / 100)) + a.moveSpeedPenalty;
  const memCapBonus = ench.memory_capacity_bonus ?? ench.memory_cap_bonus ?? 0;
  const memCapAdd = ench.add_memory_capacity ?? ench.additional_memory_capacity ?? 0;

  return [
    {
      title: 'Attributes',
      rows: [
        { label: 'Strength', value: `${Math.round(str * 10) / 10}` },
        { label: 'Vigor', value: `${Math.round(vig * 10) / 10}` },
        { label: 'Agility', value: `${Math.round(agi * 10) / 10}` },
        { label: 'Dexterity', value: `${Math.round(dex * 10) / 10}` },
        { label: 'Will', value: `${Math.round(will * 10) / 10}` },
        { label: 'Knowledge', value: `${Math.round(kno * 10) / 10}` },
        { label: 'Resourcefulness', value: `${Math.round(res * 10) / 10}` },
      ],
    },
    {
      title: 'Health & Recovery',
      rows: [
        { label: 'Health', value: `${Math.round(baseHealth)}` },
        { label: 'Physical Healing', value: `${ench.physical_healing ?? 0}` },
        { label: 'Magical Healing', value: `${ench.magical_healing ?? 0}` },
        { label: 'Physical Healing Bonus', value: pct(ench.physical_healing_bonus ?? 0) },
        { label: 'Magical Healing Bonus', value: pct(ench.magical_healing_bonus ?? 0) },
        { label: 'Health Recovery Bonus', value: pct(healthRecoveryCurve(vig) + (ench.health_recovery_bonus ?? 0)) },
      ],
    },
    {
      title: 'Memory & Casting',
      rows: [
        { label: 'Memory Capacity', value: `${Math.ceil(memoryCapCurve(kno) * (1 + memCapBonus / 100)) + memCapAdd}` },
        { label: 'Memory Spell Payload', value: `${ench.memory_spell_payload ?? ench.spell_payload ?? 0}` },
        { label: 'Memory Music Payload', value: `${ench.memory_music_payload ?? ench.song_payload ?? 0}` },
        { label: 'Max Spell Count', value: `${ench.max_spell_count ?? 0}` },
        { label: 'Spell Recovery Bonus', value: pct(memoryRecoveryCurve(kno) + (ench.spell_recovery_bonus ?? 0)) },
        { label: 'Spell Casting Speed', value: pct(spellCastCurve(kno) + (ench.spell_casting_speed ?? 0)) },
      ],
    },
    {
      title: 'Speed',
      rows: [
        { label: 'Utility Effectiveness', value: pct(ench.utility_effectiveness ?? 0) },
        { label: 'Luck', value: `${Math.min(500, ench.luck ?? 0)}` },
        { label: 'Move Speed', value: `${Math.round(moveSpeedTotal)} (${pct(Math.round((moveSpeedTotal - 300) / 3 * 10) / 10)})` },
        { label: 'Action Speed', value: pct(actionSpeedCurve(actionRating) + (ench.action_speed ?? 0)) },
        { label: 'Manual Dexterity', value: pct(Math.min(50, manualDexCurve(dex))) },
        { label: 'Equip Speed', value: pct(equipSpeedCurve(dex) + (ench.item_equip_speed ?? 0)) },
        { label: 'Regular Interaction Speed', value: pct(regInteractCurve(interactRating) + (ench.regular_interaction_speed ?? 0)) },
        { label: 'Magical Interaction Speed', value: pct(magicInteractCurve(will)) },
      ],
    },
    {
      title: 'Durations & Cooldowns',
      rows: [
        { label: 'Persuasiveness', value: `${Math.round(persuasivenessCurve(res) * 10) / 10}` },
        { label: 'Buff Duration Bonus', value: pct(buffDurCurve(will) + (ench.buff_duration_bonus ?? 0)) },
        { label: 'Debuff Duration Reduction', value: pct(-(debuffDurCurve(will) - (ench.debuff_duration_reduction ?? ench.debuff_duration_bonus ?? 0))) },
        { label: 'Cooldown Reduction Bonus', value: pct(Math.min(65, cooldownCurve(res) + (ench.cooldown_reduction ?? 0) + (ench.cooldown_reduction_bonus ?? 0))) },
      ],
    },
    {
      title: 'Defense',
      rows: [
        { label: 'Armor Penetration', value: pct(ench.armor_penetration ?? 0) },
        { label: 'Magic Penetration', value: pct(ench.magic_penetration ?? ench.magical_penetration ?? 0) },
        { label: 'Headshot Damage Reduction', value: pct(ench.headshot_damage_reduction ?? 0) },
        { label: 'Projectile Damage Reduction', value: pct(ench.projectile_damage_reduction ?? 0) },
        {
          label: 'Physical Damage Reduction', value: pct(Math.min(65, physDRCurve(armorRating) + (ench.physical_damage_reduction_bonus ?? 0) + (ench.physical_damage_reduction ?? 0))),
          sub: [{ label: 'From Armor Rating', value: `${armorRating} (${pct(physDRCurve(armorRating))})` }, { label: 'From Bonuses', value: pct((ench.physical_damage_reduction_bonus ?? 0) + (ench.physical_damage_reduction ?? 0)) }],
        },
        {
          label: 'Magical Damage Reduction', value: pct(Math.min(65, magicDRCurve(magicResist) + (ench.magical_damage_reduction_bonus ?? 0) + (ench.magical_damage_reduction ?? 0))),
          sub: [{ label: 'From Magic Resistance', value: `${Math.round(magicResist)} (${pct(magicDRCurve(magicResist))})` }, { label: 'From Bonuses', value: pct((ench.magical_damage_reduction_bonus ?? 0) + (ench.magical_damage_reduction ?? 0)) }],
        },
        { label: 'Undead Damage Reduction', value: pct(ench.undead_damage_reduction ?? 0) },
        { label: 'Demon Damage Reduction', value: pct(ench.demon_damage_reduction ?? 0) },
      ],
    },
    {
      title: 'Offense',
      rows: [
        { label: 'Headshot Damage Bonus', value: pct(ench.headshot_damage_bonus ?? 0) },
        {
          label: 'Physical Power Bonus', value: pct(physPowerBonus(physPower) + (ench.physical_power_bonus ?? 0) + (ench.physical_damage_bonus ?? 0)),
          sub: [{ label: 'From Physical Power', value: `${physPower} (${pct(physPowerBonus(physPower))})` }, { label: 'From Bonuses', value: pct((ench.physical_power_bonus ?? 0) + (ench.physical_damage_bonus ?? 0)) }],
        },
        {
          label: 'Magic Power Bonus', value: pct(magicPowerBonus(magicPower) + (ench.magic_power_bonus ?? 0) + (ench.magical_power_bonus ?? 0) + (ench.magical_damage_bonus ?? 0)),
          sub: [{ label: 'From Magic Power', value: `${magicPower} (${pct(magicPowerBonus(magicPower))})` }, { label: 'From Bonuses', value: pct((ench.magic_power_bonus ?? 0) + (ench.magical_power_bonus ?? 0) + (ench.magical_damage_bonus ?? 0)) }],
        },
        { label: 'Undead Damage Bonus', value: pct(ench.undead_damage_bonus ?? 0) },
        { label: 'Demon Damage Bonus', value: pct(ench.demon_damage_bonus ?? 0) },
        { label: 'True Physical Damage', value: `${ench.true_physical_damage ?? 0}` },
        { label: 'True Magical Damage', value: `${ench.true_magical_damage ?? 0}` },
        { label: 'Additional Physical Damage', value: `${ench.additional_physical_damage ?? 0}` },
        { label: 'Additional Magical Damage', value: `${ench.additional_magical_damage ?? 0}` },
        { label: 'Weapon Damage', value: `${(ench.weapon_damage ?? 0) + (ench.additional_weapon_damage ?? 0)}` },
        { label: 'Impact Power', value: `${ench.impact_power ?? 0}` },
        { label: 'Impact Resistance', value: `${ench.impact_resistance ?? 0}` },
        { label: 'Backstab Power', value: `${ench.physical_backstab_power ?? ench.backstab_power ?? 0}` },
        { label: 'Ammo Count', value: `${ench.ammo_count ?? 0}` },
      ],
    },
  ];
}
