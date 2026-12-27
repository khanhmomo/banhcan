import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

/**
 * Default Starting Address behavior: the configured origin is the only
 * origin ever used, one-way totals exclude any return journey, missing or
 * invalid configuration blocks planning, and trips snapshot the origin at
 * creation so later setting changes cannot alter them.
 */
const driver = { device: 'driver-phone' };
const kitchen = { device: 'kitchen-ipad' };

let replset: MongoMemoryReplSet;
let services: {
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  getOrder: typeof import('../../src/server/services/orders.ts').getOrder;
  setKitchenUnitState: typeof import('../../src/server/services/kitchen.ts').setKitchenUnitState;
  resolveOrderLocation: typeof import('../../src/server/services/orders.ts').resolveOrderLocation;
  planTrip: typeof import('../../src/server/services/trips.ts').planTrip;
  startTrip: typeof import('../../src/server/services/trips.ts').startTrip;
  endTrip: typeof import('../../src/server/services/trips.ts').endTrip;
  completeStopOrder: typeof import('../../src/server/services/trips.ts').completeStopOrder;
  getActiveTrip: typeof import('../../src/server/services/trips.ts').getActiveTrip;
  setDeliveryOrigin: typeof import('../../src/server/services/settings.ts').setDeliveryOrigin;
  getDeliveryOrigin: typeof import('../../src/server/services/settings.ts').getDeliveryOrigin;
  MongoClient: typeof import('mongodb').MongoClient;
};
let customerId = '';
const businessDate = '2026-12-24';

function orderInput(overrides: Record<string, unknown> = {}) {
  return {
    customerId,
    creationIdempotencyKey: crypto.randomUUID(),
    businessDate,
    fulfillment: 'delivery' as const,
    locationText: '1000 Test Street, Houston, TX 77000',
    deliveryInstructions: '',
    customerNotes: '',
    items: [
      {
        productSku: 'PARTY_TRAY' as const,
        proteinOption: 'regular' as const,
        note: '',
        allergyFlag: false,
      },
    ],
    feeCents: 0,
    discountCents: 0,
    ...overrides,
  };
}

const ORIGIN_A =
  'https://www.google.com/maps/place/Home/@29.7,-95.4,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M';
const ORIGIN_B =
  'https://www.google.com/maps/place/NewHome/@29.75,-95.35,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M';

async function makeReadyOrder(lat = 29.76, lng = -95.36, placeId = 'ChIJd8BlQ2bQI4cRLm2VnKjVk3M') {
  const orderId = await services.createOrder(driver, orderInput());
  const order = await services.getOrder(orderId);
  await services.resolveOrderLocation(driver, orderId, {
    text: `https://www.google.com/maps/place/X/@${lat},${lng},17z/data=!3m1!4b1!4m2!3m1!1s${placeId}`,
    confirmManual: true,
    saveAsLocationName: '',
    expectedVersion: order.version,
  });
  for (const item of order.items) {
    await services.setKitchenUnitState(kitchen, orderId, item.itemId, 'packed');
  }
  return orderId;
}

before(async () => {
  replset = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_origin_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';
  process.env.ROUTING_PROVIDER = 'fake';

  const [schema, customers, orders, kitchenSvc, trips, settings, mongodb] = await Promise.all([
    import('../../src/server/db/schema.ts'),
    import('../../src/server/services/customers.ts'),
    import('../../src/server/services/orders.ts'),
    import('../../src/server/services/kitchen.ts'),
    import('../../src/server/services/trips.ts'),
    import('../../src/server/services/settings.ts'),
    import('mongodb'),
  ]);
  services = {
    migrateDatabase: schema.migrateDatabase,
    createCustomer: customers.createCustomer,
    createOrder: orders.createOrder,
    getOrder: orders.getOrder,
    setKitchenUnitState: kitchenSvc.setKitchenUnitState,
    resolveOrderLocation: orders.resolveOrderLocation,
    planTrip: trips.planTrip,
    startTrip: trips.startTrip,
    endTrip: trips.endTrip,
    completeStopOrder: trips.completeStopOrder,
    getActiveTrip: trips.getActiveTrip,
    setDeliveryOrigin: settings.setDeliveryOrigin,
    getDeliveryOrigin: settings.getDeliveryOrigin,
    MongoClient: mongodb.MongoClient,
  };
  const migrateClient = new services.MongoClient(process.env.MONGODB_URI!);
  await migrateClient.connect();
  await services.migrateDatabase(migrateClient.db(process.env.MONGODB_DB));
  await migrateClient.close();
  customerId = await services.createCustomer(driver, {
    displayName: 'Origin Customer',
    phone: '7135550100',
    savedAddresses: [],
  });
});

after(async () => {
  if (globalThis.__banhCanMongoClientPromise) {
    const client = await globalThis.__banhCanMongoClientPromise;
    await client.close();
    globalThis.__banhCanMongoClientPromise = undefined;
  }
  await replset?.stop();
});

test('planning is blocked when the origin is not configured — no silent fallback', async () => {
  const orderId = await makeReadyOrder();
  await assert.rejects(
    services.planTrip(driver, { businessDate, orderIds: [orderId] }),
    /not configured|xuất phát/i,
  );
});

test('unresolvable origin text is rejected at save time', async () => {
  await assert.rejects(
    services.setDeliveryOrigin(driver, { text: 'nhà của ai đó không biết ở đâu' }),
    /not a recognizable address/i,
  );
  assert.equal(await services.getDeliveryOrigin(), null, 'nothing was persisted');
});

test('plan uses the configured origin with one-way totals — no return leg', async () => {
  await services.setDeliveryOrigin(driver, { text: ORIGIN_A });
  const first = await makeReadyOrder();
  const second = await makeReadyOrder(29.72, -95.44, 'ChIJSecondStopXxxxxxxxxxxxx');
  const proposal = await services.planTrip(driver, { businessDate, orderIds: [first, second] });

  assert.ok(proposal.origin.text.includes('google.com'), 'origin is the configured address');
  assert.equal(proposal.origin.lat, 29.7, 'origin coordinates persisted');
  assert.equal(proposal.stops.length, 2, 'origin is never counted as a stop');

  // The fake provider emits exactly one leg per stop — all arriving at a
  // delivery stop, none returning anywhere. Totals are the sum of those
  // legs only: the origin→first-stop leg is included and nothing more.
  assert.ok(proposal.totalDistanceMeters != null && proposal.totalDistanceMeters > 0);
  assert.ok(proposal.totalDurationSeconds != null && proposal.totalDurationSeconds > 0);
  let legSum = 0;
  let durationSum = 0;
  for (const stop of proposal.stops) {
    assert.ok(stop.legDistanceMeters != null, 'every stop has a leg — including the first');
    assert.ok(stop.legDurationSeconds != null);
    legSum += stop.legDistanceMeters!;
    durationSum += stop.legDurationSeconds!;
  }
  assert.equal(proposal.totalDistanceMeters, legSum, 'totals equal stop legs — no return leg');
  assert.equal(proposal.totalDurationSeconds, durationSum);
  for (const stop of proposal.stops) {
    assert.ok(stop.etaLocal, 'ETA present — driven by cumulative legs from the origin');
  }
});

test('origin snapshot is frozen at trip creation — later setting changes do not alter it', async () => {
  const orderId = await makeReadyOrder();
  const proposal = await services.planTrip(driver, { businessDate, orderIds: [orderId] });
  const started = await services.startTrip(driver, {
    businessDate,
    orderedIds: proposal.orderedIds,
    routeMetadata: {
      provider: proposal.provider,
      optimized: proposal.optimized,
      totalDistanceMeters: proposal.totalDistanceMeters,
      totalDurationSeconds: proposal.totalDurationSeconds,
      polyline: proposal.polyline,
      manualOverride: false,
    },
    creationIdempotencyKey: crypto.randomUUID(),
  });
  const trip = await services.getActiveTrip();
  assert.equal(trip!._id.toString(), started.tripId);
  assert.ok(trip!.originSnapshot.text.includes('/place/Home/'), 'snapshot is origin A');

  // Change the configured default — the active trip must not move.
  await services.setDeliveryOrigin(driver, { text: ORIGIN_B });
  const reloaded = await services.getActiveTrip();
  assert.ok(
    reloaded!.originSnapshot.text.includes('/place/Home/'),
    'active trip keeps the creation-time origin',
  );
  assert.equal(reloaded!.originSnapshot.lat, 29.7);

  // New planning uses the new origin.
  const fresh = await makeReadyOrder();
  const freshProposal = await services.planTrip(driver, { businessDate, orderIds: [fresh] });
  assert.ok(freshProposal.origin.text.includes('/place/NewHome/'), 'new plans use the new origin');

  // Close out the active trip so later tests are unaffected.
  const active = await services.getActiveTrip();
  for (const stop of active!.stops) {
    for (const entry of stop.orders) {
      await services.completeStopOrder(driver, {
        tripId: started.tripId,
        stopId: stop.stopId,
        orderId: entry.orderId.toString(),
        outcome: 'delivered_unpaid',
        idempotencyKey: crypto.randomUUID(),
        expectedVersion: (await services.getActiveTrip())!.version,
      });
    }
  }
  const closing = await services.getActiveTrip();
  await services.endTrip(driver, { tripId: started.tripId, expectedVersion: closing!.version });
});

test('per-trip origin input is ignored — the schema strips it entirely', async () => {
  const orderId = await makeReadyOrder();
  const proposal = await services.planTrip(driver, {
    businessDate,
    orderIds: [orderId],
    // A malicious or stale client cannot override the fixed origin.
    originText: '12345 Somewhere Else, Houston, TX',
  } as never);
  assert.ok(
    proposal.origin.text.includes('/place/NewHome/'),
    'configured origin used regardless of client input',
  );
});
