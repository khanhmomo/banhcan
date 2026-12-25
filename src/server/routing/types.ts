/**
 * Routing provider abstraction. The routing engine only ever accepts
 * verified, routable destinations; providers must never invent estimates —
 * when real routing data is unavailable, distance/duration fields are null
 * and the result is explicitly marked as a manual sequence.
 */
export type RoutablePoint = {
  lat?: number;
  lng?: number;
  placeId?: string;
  address?: string;
};

export type OptimizeStop = {
  key: string;
  point: RoutablePoint;
};

export type OptimizeInput = {
  origin: RoutablePoint;
  /** Return location — usually the same as the origin. */
  destination: RoutablePoint;
  stops: OptimizeStop[];
  departureTime?: Date;
  /** When true, keep the given stop order — compute real road costs for a
   * manually chosen sequence instead of optimizing it. */
  respectOrder?: boolean;
};

export type RouteLeg = {
  /** Key of the stop this leg arrives at, or null for the return leg. */
  arriveStopKey: string | null;
  distanceMeters: number | null;
  durationSeconds: number | null;
};

export type OptimizeResult = {
  /** Stop keys in recommended visitation order. */
  orderedKeys: string[];
  legs: RouteLeg[];
  totalDistanceMeters: number | null;
  totalDurationSeconds: number | null;
  /** Encoded polyline for visualization, when the provider supplies one. */
  polyline?: string;
  provider: string;
  /** True when the order is road-optimized; false for manual sequences. */
  optimized: boolean;
  warnings: string[];
  generatedAt: Date;
};

export interface RoutingProvider {
  readonly name: string;
  optimize(input: OptimizeInput): Promise<OptimizeResult>;
}

export class RoutingError extends Error {
  constructor(
    message: string,
    readonly code: 'unavailable' | 'credentials' | 'quota' | 'invalid' | 'unsupported',
  ) {
    super(message);
    this.name = 'RoutingError';
  }
}
