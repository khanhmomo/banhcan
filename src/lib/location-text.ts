/**
 * Location text normalization and recognition helpers.
 * Isomorphic — safe for client and server use.
 */

/**
 * Normalize a location name for accent-insensitive matching.
 * Handles Vietnamese characters including đ/Đ (which do not decompose under NFD).
 */
export function normalizeLocationName(input: string): string {
  return input
    .replace(/[đĐ]/g, (char) => (char === 'đ' ? 'd' : 'D'))
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const STREET_SUFFIXES = new Set([
  'st',
  'street',
  'ave',
  'avenue',
  'blvd',
  'boulevard',
  'dr',
  'drive',
  'ln',
  'lane',
  'rd',
  'road',
  'hwy',
  'highway',
  'ct',
  'court',
  'cir',
  'circle',
  'way',
  'pkwy',
  'parkway',
  'fwy',
  'freeway',
  'trl',
  'trail',
  'pl',
  'place',
  'ter',
  'terrace',
]);

/** Heuristic: does this text look like a street address (vs a name/landmark)? */
export function looksLikeStreetAddress(input: string): boolean {
  const normalized = normalizeLocationName(input);
  if (!normalized) return false;
  const tokens = normalized.split(' ');
  const hasNumber = tokens.some((token) => /^\d{1,6}[a-z]?$/.test(token));
  if (!hasNumber) return false;
  // Leading house number ("8200 Broadway") or any street suffix token.
  if (/^\d{1,6}[a-z]?$/.test(tokens[0] ?? '')) return true;
  return tokens.some((token) => STREET_SUFFIXES.has(token));
}
