export const MAX_NAME_LENGTH = 40;

/** Tidies what someone typed into the text shown on the box. Throws when nothing is left. */
export function displayName(raw: string): string {
  const text = raw
    .toWellFormed()
    .normalize('NFC')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();
  const clipped = Array.from(text).slice(0, MAX_NAME_LENGTH).join('').trim();
  if (clipped === '') throw new RangeError('A box needs a name.');
  return clipped;
}

/**
 * The text that seeds the box. "Ada", "ADA" and " ada " share one box, and so do
 * "Σταμάτης" and "ΣΤΑΜΆΤΗΣ": final sigma folds into sigma. Accents are kept.
 */
export function seedName(raw: string): string {
  return displayName(raw).normalize('NFKC').toLowerCase().replace(/ς/g, 'σ').normalize('NFKC');
}
