import { parseGoogleMapsLink } from '@/lib/maps-link';

/**
 * Expand a shortened Google Maps share link (maps.app.goo.gl / goo.gl/maps)
 * by following its redirect server-side, then parse the full URL for
 * coordinates and a place id. The Google Maps app produces shortened links
 * for every shared pin, so without expansion those destinations never become
 * routable. Returns null on any failure — expansion is best-effort and must
 * never block order intake.
 */
export async function expandShortMapsLink(url: string): Promise<{
  finalUrl: string;
  parsed: ReturnType<typeof parseGoogleMapsLink>;
} | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let response: Response;
    try {
      response = await fetch(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; banh-can-ops)' },
      });
    } finally {
      clearTimeout(timeout);
    }
    // The final URL is all we need — discard the HTML body.
    await response.body?.cancel().catch(() => undefined);
    const finalUrl = response.url;
    if (!finalUrl || finalUrl === url) return null;
    const parsed = parseGoogleMapsLink(finalUrl);
    if (!parsed.valid || parsed.kind !== 'full') return null;

    // Some shared pins expand to a text-query URL without coordinates. When
    // geocoding credentials are configured, resolve the query so the
    // destination still becomes routable.
    const hasCoords = parsed.lat !== undefined && parsed.lng !== undefined;
    if (!hasCoords && !parsed.placeId && parsed.query && process.env.GOOGLE_MAPS_SERVER_KEY) {
      try {
        const { geocodeAddress } = await import('@/server/routing/google');
        const geocoded = await geocodeAddress(process.env.GOOGLE_MAPS_SERVER_KEY, parsed.query);
        if (geocoded) {
          parsed.lat = geocoded.lat;
          parsed.lng = geocoded.lng;
          if (geocoded.placeId) parsed.placeId = geocoded.placeId;
          if (geocoded.formattedAddress) parsed.query = geocoded.formattedAddress;
        }
      } catch {
        // Geocoding failure never blocks intake — coords simply stay absent.
      }
    }
    return { finalUrl, parsed };
  } catch {
    return null;
  }
}
