import type { OptimizeInput, OptimizeResult, RoutingProvider } from '@/server/routing/types';

/**
 * Manual fallback: preserves the driver's chosen order, provides no invented
 * estimates. Explicitly labeled as not optimized — the family can always
 * fulfill valid orders manually even without routing credentials.
 */
export const manualProvider: RoutingProvider = {
  name: 'manual',
  async optimize(input: OptimizeInput): Promise<OptimizeResult> {
    return {
      orderedKeys: input.stops.map((stop) => stop.key),
      legs: input.stops.map((stop) => ({
        arriveStopKey: stop.key,
        distanceMeters: null,
        durationSeconds: null,
      })),
      totalDistanceMeters: null,
      totalDurationSeconds: null,
      provider: 'manual',
      optimized: false,
      warnings: [],
      generatedAt: new Date(),
    };
  },
};
