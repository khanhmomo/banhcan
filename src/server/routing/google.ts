import 'server-only';

import {
  RoutingError,
  type OptimizeInput,
  type OptimizeResult,
  type RoutingProvider,
} from '@/server/routing/types';

const ROUTES_ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const GEOCODE_ENDPOINT = 'https://maps.googleapis.com/maps/api/geocode/json';

/**
 * Google Maps Platform provider. Uses the Routes API computeRoutes method
 * with optimizeWaypointOrder for road-based stop sequencing (up to 25
 * intermediate waypoints — plenty for a family business day), traffic-aware
 * routing when departure times are known, and the Geocoding API for address
 * verification. Requires a server-restricted API key in
 * GOOGLE_MAPS_SERVER_KEY — never bundled client-side.
 */
export function createGoogleProvider(apiKey: string): RoutingProvider {
  return {
    name: 'google',
    async optimize(input: OptimizeInput): Promise<OptimizeResult> {
      if (input.stops.length > 25) {
        throw new RoutingError(
          'Routes API supports at most 25 intermediate waypoints',
          'unsupported',
        );
      }
      const body: Record<string, unknown> = {
        origin: toWaypoint(input.origin),
        destination: toWaypoint(input.destination),
        intermediates: input.stops.map((stop) => toWaypoint(stop.point)),
        travelMode: 'DRIVE',
        routingPreference: input.departureTime ? 'TRAFFIC_AWARE' : 'TRAFFIC_UNAWARE',
        optimizeWaypointOrder: input.stops.length > 1 && !input.respectOrder,
        computeAlternativeRoutes: false,
      };
      if (input.departureTime) {
        body.departureTime = input.departureTime.toISOString();
      }

      const response = await fetch(ROUTES_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.optimizedIntermediateWaypointIndex,routes.legs.duration,routes.legs.distanceMeters',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        if (response.status === 403) {
          throw new RoutingError(
            `Google Routes access denied: ${text.slice(0, 200)}`,
            'credentials',
          );
        }
        if (response.status === 429) {
          throw new RoutingError('Google Routes quota exceeded', 'quota');
        }
        throw new RoutingError(
          `Google Routes request failed (${response.status}): ${text.slice(0, 200)}`,
          'unavailable',
        );
      }

      const data = (await response.json()) as {
        routes?: {
          duration?: string;
          distanceMeters?: number;
          polyline?: { encodedPolyline?: string };
          optimizedIntermediateWaypointIndex?: number[];
          legs?: { duration?: string; distanceMeters?: number }[];
        }[];
      };
      const route = data.routes?.[0];
      if (!route) throw new RoutingError('Google Routes returned no route', 'unavailable');

      // Map optimized waypoint indices back to stop keys. Indices refer to
      // the order intermediates were submitted; absent for a single stop.
      const permutation = route.optimizedIntermediateWaypointIndex;
      const orderedKeys =
        permutation && permutation.length === input.stops.length
          ? permutation.map((index) => input.stops[index]!.key)
          : input.stops.map((stop) => stop.key);

      // A round trip with N stops produces N+1 legs following the optimized
      // visit order: legs[0..N-1] each arrive at a stop, legs[N] is the
      // return leg back to the destination.
      const rawLegs = route.legs ?? [];
      const legs = rawLegs.map((leg, index) => ({
        arriveStopKey: index < orderedKeys.length ? orderedKeys[index]! : null,
        distanceMeters: leg.distanceMeters ?? null,
        durationSeconds: leg.duration ? Number.parseInt(leg.duration.replace('s', ''), 10) : null,
      }));

      return {
        orderedKeys,
        legs,
        totalDistanceMeters: route.distanceMeters ?? null,
        totalDurationSeconds: route.duration
          ? Number.parseInt(route.duration.replace('s', ''), 10)
          : null,
        polyline: route.polyline?.encodedPolyline,
        provider: 'google',
        optimized: input.stops.length > 1 && !input.respectOrder,
        warnings: [],
        generatedAt: new Date(),
      };
    },
  };
}

function toWaypoint(point: OptimizeInput['origin']): Record<string, unknown> {
  if (point.lat !== undefined && point.lng !== undefined) {
    return { location: { latLng: { latitude: point.lat, longitude: point.lng } } };
  }
  if (point.placeId) return { placeId: point.placeId };
  if (point.address) return { address: point.address };
  throw new RoutingError(
    'A routable point requires coordinates, a place ID, or an address',
    'invalid',
  );
}

export type GeocodeResult = {
  formattedAddress: string;
  lat: number;
  lng: number;
  placeId: string;
};

/** Geocode a street address for verification. Returns null when not found. */
export async function geocodeAddress(
  apiKey: string,
  address: string,
): Promise<GeocodeResult | null> {
  const url = new URL(GEOCODE_ENDPOINT);
  url.searchParams.set('address', address);
  url.searchParams.set('key', apiKey);
  // Greater Houston as default geographic context, not an absolute restriction.
  url.searchParams.set('bounds', '29.3,-96.0|30.4,-94.7');
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    throw new RoutingError(`Geocoding request failed (${response.status})`, 'unavailable');
  }
  const data = (await response.json()) as {
    status: string;
    results?: {
      formatted_address: string;
      place_id: string;
      geometry: { location: { lat: number; lng: number } };
    }[];
  };
  if (data.status === 'REQUEST_DENIED') {
    throw new RoutingError('Geocoding access denied — check API key restrictions', 'credentials');
  }
  if (data.status === 'OVER_QUERY_LIMIT') {
    throw new RoutingError('Geocoding quota exceeded', 'quota');
  }
  const first = data.results?.[0];
  if (!first) return null;
  return {
    formattedAddress: first.formatted_address,
    lat: first.geometry.location.lat,
    lng: first.geometry.location.lng,
    placeId: first.place_id,
  };
}
