// Display-name styling hooks. "Ligaie" gets a special blue-green gradient
// wherever their name appears (chat senders, account name, ...).
export const SPECIAL_NAMES: Record<string, string> = {
  ligaie: 'ligae-name',
};

export function nameClass(name: string | null | undefined): string {
  const key = (name || '').trim().toLowerCase();
  return SPECIAL_NAMES[key] || '';
}
