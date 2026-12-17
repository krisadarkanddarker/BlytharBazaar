// Trade-chat shorthand shared by the Trade Chat page and the Home chat preview.
// Meanings come from community posts (2024 Steam thread), so keep this list to
// terms that have been confirmed.
export const KEY_ITEMS: Record<string, string> = {
  sk: 'id.item.skull_key',
  gk: 'id.item.golden_key',
  fk: 'id.item.frozen_iron_key',
};
export const TERMS: Record<string, string> = {
  sk: 'Skull Key. Players trade keys like currency.',
  gk: 'Golden Key. Players trade keys like currency.',
  fk: 'Frozen Key (Frozen Iron Key in game). Players trade keys like currency.',
  wtb: 'Want to buy',
  wts: 'Want to sell',
  wtt: 'Want to trade: your item for theirs',
  bis: 'Best in slot: the best gear for a build',
  lfg: 'Looking for group',
};
// Optional leading count ("2SK"); not part of a longer word.
export const TERM_REGEX = /(?<![A-Za-z])(\d+)?(sk|gk|fk|wtb|wts|wtt|bis|lfg)(?![A-Za-z])/gi;
export const TERM_CLASS = 'text-[#e6c65a] bg-[#e6c65a]/15 border-b border-dotted border-[#e6c65a] rounded px-0.5 cursor-help font-semibold';
