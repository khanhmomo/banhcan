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
      // One-way routing: the journey runs origin → … → final stop. No return
      // leg is ever requested, computed, or included in totals.
      //
      // Google's optimizeWaypointOrder permutes only the *intermediates* —
      // the destination stays fixed. A truly open-ended one-way optimization
      // therefore evaluates each stop as the candidate final destination
      // (one request per candidate, in parallel) and keeps the cheapest
      // total duration. Families plan a handful of stops once per trip, so
      // the burst stays small; manual sequences always use a single request.
      const shouldOptimize = input.stops.length > 1 && !input.respectOrder;
      const candidates = shouldOptimize
        ? input.stops.map((stop) => [stop])
        : [[input.stops[input.stops.length - 1]!]];

      const attempts = await Promise.all(
        candidates.map(async ([finalStop]) => {
          const intermediates = input.stops.filter((stop) => stop.key !== finalStop!.key);
          const body: Record<string, unknown> = {
            origin: toWaypoint(input.origin),
            destination: toWaypoint(finalStop!.point),
            intermediates: intermediates.map((stop) => toWaypoint(stop.point)),
            travelMode: 'DRIVE',
            routingPreference: input.departureTime ? 'TRAFFIC_AWARE' : 'TRAFFIC_UNAWARE',
            optimizeWaypointOrder: shouldOptimize && intermediates.length > 1,
            computeAlternativeRoutes: false,
          };
          if (input.departureTime) {
            body.departureTime = input.departureTime.toISOString();
          }
          const route = await computeRoutes(apiKey, body);
          return { route, finalStop: finalStop!, intermediates };
        }),
      );

      // Cheapest total driving duration wins; distance breaks ties.
      const scored = attempts.map((attempt) => ({
        ...attempt,
        durationSeconds: attempt.route.duration
          ? Number.parseInt(attempt.route.duration.replace('s', ''), 10)
          : null,
        distanceMeters: attempt.route.distanceMeters ?? null,
      }));
      const best = scored.reduce((winner, candidate) => {
        const candidateCost = candidate.durationSeconds ?? candidate.distanceMeters ?? Infinity;
        const winnerCost = winner.durationSeconds ?? winner.distanceMeters ?? Infinity;
        return candidateCost < winnerCost ? candidate : winner;
      });

      // Map optimized waypoint indices back to stop keys. Indices refer to
      // the order intermediates were submitted; absent for a single stop.
      // The fixed destination is always the final stop of the journey.
      const permutation = best.route.optimizedIntermediateWaypointIndex;
      const orderedIntermediates =
        permutation && permutation.length === best.intermediates.length
          ? permutation.map((index) => best.intermediates[index]!.key)
          : best.intermediates.map((stop) => stop.key);
      const orderedKeys = [...orderedIntermediates, best.finalStop.key];

      // A one-way route with N stops produces exactly N legs following the
      // visit order — every leg arrives at a stop, none returns anywhere.
      const rawLegs = best.route.legs ?? [];
      const legs = rawLegs.map((leg, index) => ({
        arriveStopKey: index < orderedKeys.length ? orderedKeys[index]! : null,
        distanceMeters: leg.distanceMeters ?? null,
        durationSeconds: leg.duration ? Number.parseInt(leg.duration.replace('s', ''), 10) : null,
      }));

      return {
        orderedKeys,
        legs,
        totalDistanceMeters: best.distanceMeters,
        totalDurationSeconds: best.durationSeconds,
        polyline: best.route.polyline?.encodedPolyline,
        provider: 'google',
        optimized: shouldOptimize,
        warnings: [],
        generatedAt: new Date(),
      };
    },
  };
}

type ComputeRouteResult = {
  duration?: string;
  distanceMeters?: number;
  polyline?: { encodedPolyline?: string };
  optimizedIntermediateWaypointIndex?: number[];
  legs?: { duration?: string; distanceMeters?: number }[];
};

async function computeRoutes(
  apiKey: string,
  body: Record<string, unknown>,
): Promise<ComputeRouteResult> {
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
      throw new RoutingError(`Google Routes access denied: ${text.slice(0, 200)}`, 'credentials');
    }
    if (response.status === 429) {
      throw new RoutingError('Google Routes quota exceeded', 'quota');
    }
    throw new RoutingError(
      `Google Routes request failed (${response.status}): ${text.slice(0, 200)}`,
      'unavailable',
    );
  }

  const data = (await response.json()) as { routes?: ComputeRouteResult[] };
  const route = data.routes?.[0];
  if (!route) throw new RoutingError('Google Routes returned no route', 'unavailable');
  return route;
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
