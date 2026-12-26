import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { createGoogleProvider } from '@/server/routing/google';

/**
 * Google provider one-way semantics, verified against a mocked Routes API:
 * no return leg is ever requested or included, the origin genuinely
 * influences the optimized sequence, and per-candidate-destination
 * evaluation finds the cheapest open-ended journey.
 */

type FetchCall = { body: Record<string, unknown> };
let calls: FetchCall[] = [];
let handler: (body: Record<string, unknown>) => unknown;

function mockFetch() {
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
    calls.push({ body });
    return {
      ok: true,
      json: async () => ({ routes: [handler(body)] }),
      text: async () => '',
    } as Response;
  }) as typeof fetch;
}

const realFetch = globalThis.fetch;
before(() => {
  calls = [];
  mockFetch();
});
after(() => {
  globalThis.fetch = realFetch;
});

function stop(key: string, lat: number, lng: number) {
  return { key, point: { lat, lng } };
}

test('single-stop trips issue one request with the stop as destination — no return to origin', async () => {
  calls = [];
  handler = () => ({
    duration: '900s',
    distanceMeters: 5000,
    polyline: { encodedPolyline: 'abc' },
    legs: [{ duration: '900s', distanceMeters: 5000 }],
  });
  const provider = createGoogleProvider('test-key');
  const result = await provider.optimize({
    origin: { lat: 29.7, lng: -95.4 },
    stops: [stop('only', 29.76, -95.36)],
    departureTime: new Date(Date.now() + 5 * 60 * 1000),
  });

  assert.equal(calls.length, 1, 'one request for a single stop');
  const destination = calls[0]!.body.destination as { location: { latLng: { latitude: number } } };
  assert.equal(
    destination.location.latLng.latitude,
    29.76,
    'destination is the stop — not the origin',
  );
  assert.equal(result.orderedKeys.length, 1);
  assert.equal(result.totalDurationSeconds, 900);
  assert.equal(result.totalDistanceMeters, 5000);
  assert.equal(result.legs.length, 1, 'exactly one leg — the origin→stop journey');
  assert.equal(result.legs[0]!.arriveStopKey, 'only');
  assert.equal(result.polyline, 'abc');
});

test('multi-stop optimization evaluates each candidate final stop and keeps the cheapest', async () => {
  calls = [];
  // Cost depends on which stop is the final destination: make B-final cheap.
  handler = (body) => {
    const destination = body.destination as {
      location: { latLng: { latitude: number; longitude: number } };
    };
    const lng = destination.location.latLng.longitude;
    // final stop at lng -95.20 (stop B) is the cheapest journey
    const cheap = Math.abs(lng + 95.2) < 0.001;
    return {
      duration: cheap ? '1000s' : '3000s',
      distanceMeters: cheap ? 8000 : 20000,
      optimizedIntermediateWaypointIndex: [0],
      legs: cheap
        ? [
            { duration: '600s', distanceMeters: 5000 },
            { duration: '400s', distanceMeters: 3000 },
          ]
        : [
            { duration: '2000s', distanceMeters: 15000 },
            { duration: '1000s', distanceMeters: 5000 },
          ],
    };
  };
  const provider = createGoogleProvider('test-key');
  const result = await provider.optimize({
    origin: { lat: 29.7, lng: -95.4 },
    stops: [stop('a', 29.76, -95.36), stop('b', 29.8, -95.2)],
  });

  assert.equal(calls.length, 2, 'one request per candidate final destination');
  for (const call of calls) {
    assert.equal(
      call.body.optimizeWaypointOrder,
      false,
      'single intermediate — permutation unnecessary',
    );
  }
  assert.equal(result.totalDurationSeconds, 1000, 'cheapest candidate wins');
  assert.equal(result.totalDistanceMeters, 8000);
  assert.equal(result.orderedKeys[result.orderedKeys.length - 1], 'b', 'cheapest final stop last');
  assert.equal(result.legs.length, 2, 'N legs for N stops — no extra return leg');
  assert.ok(result.legs.every((leg) => leg.arriveStopKey !== null), 'every leg arrives at a stop');
  assert.equal(result.optimized, true);
});

test('the origin determines request geometry — different origins produce different requests', async () => {
  calls = [];
  handler = () => ({
    duration: '500s',
    distanceMeters: 3000,
    optimizedIntermediateWaypointIndex: [0],
    legs: [
      { duration: '300s', distanceMeters: 2000 },
      { duration: '200s', distanceMeters: 1000 },
    ],
  });
  const provider = createGoogleProvider('test-key');
  await provider.optimize({
    origin: { lat: 29.7, lng: -95.4 },
    stops: [stop('a', 29.76, -95.36), stop('b', 29.8, -95.2)],
  });
  const firstOrigins = calls.map(
    (call) =>
      (call.body.origin as { location: { latLng: { latitude: number } } }).location.latLng
        .latitude,
  );
  assert.ok(firstOrigins.every((lat) => lat === 29.7));

  calls = [];
  await provider.optimize({
    origin: { lat: 30.1, lng: -95.9 },
    stops: [stop('a', 29.76, -95.36), stop('b', 29.8, -95.2)],
  });
  const secondOrigins = calls.map(
    (call) =>
      (call.body.origin as { location: { latLng: { latitude: number } } }).location.latLng
        .latitude,
  );
  assert.ok(
    secondOrigins.every((lat) => lat === 30.1),
    'every candidate request starts from the configured origin',
  );
});

test('respectOrder issues a single request in the given sequence', async () => {
  calls = [];
  handler = () => ({
    duration: '700s',
    distanceMeters: 4000,
    legs: [
      { duration: '400s', distanceMeters: 2500 },
      { duration: '300s', distanceMeters: 1500 },
    ],
  });
  const provider = createGoogleProvider('test-key');
  const result = await provider.optimize({
    origin: { lat: 29.7, lng: -95.4 },
    stops: [stop('a', 29.76, -95.36), stop('b', 29.8, -95.2)],
    respectOrder: true,
  });
  assert.equal(calls.length, 1, 'one request — no candidate evaluation for manual sequences');
  assert.equal(result.optimized, false);
  assert.deepEqual(result.orderedKeys, ['a', 'b'], 'input order preserved');
  assert.equal(result.totalDurationSeconds, 700, 'real road costs still returned');
});
