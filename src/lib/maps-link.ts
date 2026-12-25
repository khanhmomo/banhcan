/**
 * Google Maps URL validation and data extraction.
 * Isomorphic pure functions — no network access here.
 *
 * Supported shapes:
 *  - https://www.google.com/maps/place/<name>/@lat,lng,17z/...!3d<lat>!4d<lng>
 *  - https://www.google.com/maps?q=...&...
 *  - https://maps.google.com/...
 *  - https://maps.app.goo.gl/<code>        (shortened — needs secure expansion)
 *  - https://goo.gl/maps/<code>            (legacy shortened)
 */

export type MapsLinkParse = {
  valid: boolean;
  kind: 'full' | 'shortened' | 'invalid';
  lat?: number;
  lng?: number;
  placeId?: string;
  query?: string;
  placeName?: string;
  reason?: string;
};

function isGoogleMapsHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'maps.app.goo.gl' || host === 'goo.gl' || host === 'maps.google.com') return true;
  // www.google.com, google.com, and country variants such as google.com.vn
  if (/^(www\.)?google\.[a-z0-9.]+$/.test(host)) return true;
  return false;
}

export function parseGoogleMapsLink(input: string): MapsLinkParse {
  const trimmed = input.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { valid: false, kind: 'invalid', reason: 'Not a valid URL' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return {
      valid: false,
      kind: 'invalid',
      reason: 'Only http(s) Google Maps links are supported',
    };
  }
  const host = url.hostname.toLowerCase();
  if (!isGoogleMapsHost(host)) {
    return { valid: false, kind: 'invalid', reason: 'Not a Google Maps link' };
  }

  if (host === 'maps.app.goo.gl' || (host === 'goo.gl' && url.pathname.startsWith('/maps'))) {
    return { valid: true, kind: 'shortened' };
  }
  if (host === 'goo.gl') {
    return { valid: false, kind: 'invalid', reason: 'Unrecognized goo.gl link' };
  }

  // Full google maps URLs must live under /maps.
  if (!url.pathname.startsWith('/maps')) {
    return { valid: false, kind: 'invalid', reason: 'Google link is not a Maps URL' };
  }

  const result: MapsLinkParse = { valid: true, kind: 'full' };

  // Coordinates: prefer precise !3d!4d, fall back to viewport @lat,lng.
  const precise = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(url.pathname + url.search);
  const viewport = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url.pathname);
  const coordSource = precise ?? viewport;
  if (coordSource) {
    const lat = Number(coordSource[1]);
    const lng = Number(coordSource[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      result.lat = lat;
      result.lng = lng;
    }
  }

  const placeId =
    url.searchParams.get('place_id') ??
    /!1s(ChIJ[\w-]+)/.exec(url.pathname + url.search)?.[1] ??
    undefined;
  if (placeId) result.placeId = placeId;

  const query = url.searchParams.get('q') ?? url.searchParams.get('query');
  if (query) result.query = query;

  const placeMatch = /\/maps\/place\/([^/]+)/.exec(url.pathname);
  if (placeMatch) {
    result.placeName = decodeURIComponent(placeMatch[1]).replace(/\+/g, ' ');
  }

  return result;
}

/** True when the input string is (or contains) a supported Google Maps link. */
export function isGoogleMapsLink(input: string): boolean {
  return parseGoogleMapsLink(input).valid;
}
