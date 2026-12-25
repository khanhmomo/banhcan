import type { OptimizeInput, OptimizeResult, RoutingProvider } from '@/server/routing/types';

/**
 * Deterministic test provider — only activated when ROUTING_PROVIDER=fake is
 * explicitly set, and refused in production deployments. Produces stable,
 * reproducible ordering and clearly synthetic estimates so integration and
 * E2E tests can exercise the full trip lifecycle without network calls.
 */
export const fakeProvider: RoutingProvider = {
  name: 'fake',
  async optimize(input: OptimizeInput): Promise<OptimizeResult> {
    // Deterministic pseudo-geographic ordering: sort by hash of key so the
    // result is stable for identical inputs regardless of input order.
    const sorted = input.respectOrder
      ? [...input.stops]
      : [...input.stops].sort((a, b) => hashKey(a.key) - hashKey(b.key));
    const legs = sorted.map((stop, index) => ({
      arriveStopKey: stop.key,
      distanceMeters: 3000 + (hashKey(stop.key) % 7000),
      durationSeconds: 420 + ((hashKey(stop.key) + index) % 600),
    }));
    const totalDistance = legs.reduce((sum, leg) => sum + (leg.distanceMeters ?? 0), 0) + 4000;
    const totalDuration = legs.reduce((sum, leg) => sum + (leg.durationSeconds ?? 0), 0) + 600;
    return {
      orderedKeys: sorted.map((stop) => stop.key),
      legs: [...legs, { arriveStopKey: null, distanceMeters: 4000, durationSeconds: 600 }],
      totalDistanceMeters: totalDistance,
      totalDurationSeconds: totalDuration,
      provider: 'fake',
      optimized: !input.respectOrder,
      warnings: [],
      generatedAt: new Date(),
    };
  },
};

function hashKey(key: string): number {
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) % 1_000_003;
  }
  return hash;
}
