/**
 * Location display helpers. Isomorphic — safe for client and server use.
 *
 * The original user-entered text for a link-based location IS the raw
 * Google Maps URL (often 200+ unbroken characters). Raw URLs must never
 * be rendered as address text: they overflow mobile viewports and are
 * meaningless to read. These helpers always produce human-readable text.
 */

type DisplayableLocation = {
  text: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  resolution?: string;
  unit?: string;
};

export function isRawUrl(text: string): boolean {
  return /^https?:\/\//i.test(text.trim());
}

/**
 * Human-readable location text for display. Prefers the verified formatted
 * address; falls back to user text unless it is a raw URL, in which case a
 * concise Vietnamese label is used instead.
 */
export function displayLocationText(
  location: DisplayableLocation | null | undefined,
  mapsLabel = 'Vị trí Google Maps',
): string {
  if (!location) return '';
  if (location.formattedAddress) return location.formattedAddress;
  const text = location.text?.trim() ?? '';
  if (!text) return '';
  if (isRawUrl(text)) return mapsLabel;
  return text;
}

/**
 * The secondary line (e.g. original entry) when it adds information beyond
 * the primary display text — never a raw URL.
 */
export function displayLocationSecondary(location: DisplayableLocation | null | undefined): string {
  if (!location) return '';
  const text = location.text?.trim() ?? '';
  if (!text || isRawUrl(text)) return '';
  if (location.formattedAddress && location.formattedAddress !== text) return text;
  return '';
}
