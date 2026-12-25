import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const driver = { device: 'driver-phone' };
const kitchen = { device: 'kitchen-ipad' };

let replset: MongoMemoryReplSet;
let services: {
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  getOrder: typeof import('../../src/server/services/orders.ts').getOrder;
  deleteOrders: typeof import('../../src/server/services/deletion.ts').deleteOrders;
  recordPayment: typeof import('../../src/server/services/payments.ts').recordPayment;
  listPaymentsForOrder: typeof import('../../src/server/services/payments.ts').listPaymentsForOrder;
  setKitchenUnitState: typeof import('../../src/server/services/kitchen.ts').setKitchenUnitState;
  resolveOrderLocation: typeof import('../../src/server/services/orders.ts').resolveOrderLocation;
  planTrip: typeof import('../../src/server/services/trips.ts').planTrip;
  startTrip: typeof import('../../src/server/services/trips.ts').startTrip;
  completeStop: typeof import('../../src/server/services/trips.ts').completeStop;
  skipStop: typeof import('../../src/server/services/trips.ts').skipStop;
  resumeStop: typeof import('../../src/server/services/trips.ts').resumeStop;
  returnStop: typeof import('../../src/server/services/trips.ts').returnStop;
  releaseReturnedOrder: typeof import('../../src/server/services/trips.ts').releaseReturnedOrder;
  reorderStops: typeof import('../../src/server/services/trips.ts').reorderStops;
  reoptimizeTrip: typeof import('../../src/server/services/trips.ts').reoptimizeTrip;
  endTrip: typeof import('../../src/server/services/trips.ts').endTrip;
  getActiveTrip: typeof import('../../src/server/services/trips.ts').getActiveTrip;
  listTripsForDate: typeof import('../../src/server/services/trips.ts').listTripsForDate;
  listTripPayments: typeof import('../../src/server/services/trips.ts').listTripPayments;
  setDeliveryOrigin: typeof import('../../src/server/services/settings.ts').setDeliveryOrigin;
  MongoClient: typeof import('mongodb').MongoClient;
  ObjectId: typeof import('mongodb').ObjectId;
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
        productSku: 'TRAY' as const,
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

async function makeRoutable(orderId: string) {
  const order = await services.getOrder(orderId);
  await services.resolveOrderLocation(driver, orderId, {
    text: 'https://www.google.com/maps/place/X/@29.76,-95.36,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
    confirmManual: true,
    saveAsLocationName: '',
    expectedVersion: order.version,
  });
}

async function makeReady(orderId: string) {
  await makeRoutable(orderId);
  let order = await services.getOrder(orderId);
  for (const item of order.items) {
    await services.setKitchenUnitState(kitchen, orderId, item.itemId, 'packed');
  }
  order = await services.getOrder(orderId);
  return order;
}

async function planFor(orderIds: string[], extra: Record<string, unknown> = {}) {
  return services.planTrip(driver, {
    businessDate,
    orderIds,
    originText: '',
    isTest: false,
    ...extra,
  });
}

async function startFor(orderIds: string[], extra: Record<string, unknown> = {}) {
  const proposal = await planFor(orderIds, extra);
  return services.startTrip(driver, {
    businessDate,
    orderedIds: proposal.orderedIds,
    origin: proposal.origin,
    routeMetadata: {
      provider: proposal.provider,
      optimized: proposal.optimized,
      totalDistanceMeters: proposal.totalDistanceMeters,
      totalDurationSeconds: proposal.totalDurationSeconds,
      polyline: proposal.polyline,
      manualOverride: proposal.manualSequence,
    },
    isTest: proposal.isTest,
    creationIdempotencyKey: crypto.randomUUID(),
    ...extra,
  });
}

before(async () => {
  replset = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_trips_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';
  process.env.ROUTING_PROVIDER = 'fake';

  const [schema, customers, orders, payments, kitchenSvc, deletion, trips, settings, mongodb] =
    await Promise.all([
      import('../../src/server/db/schema.ts'),
      import('../../src/server/services/customers.ts'),
      import('../../src/server/services/orders.ts'),
      import('../../src/server/services/payments.ts'),
      import('../../src/server/services/kitchen.ts'),
      import('../../src/server/services/deletion.ts'),
      import('../../src/server/services/trips.ts'),
      import('../../src/server/services/settings.ts'),
      import('mongodb'),
    ]);
  services = {
    migrateDatabase: schema.migrateDatabase,
    createCustomer: customers.createCustomer,
    createOrder: orders.createOrder,
    getOrder: orders.getOrder,
    deleteOrders: deletion.deleteOrders,
    recordPayment: payments.recordPayment,
    listPaymentsForOrder: payments.listPaymentsForOrder,
    setKitchenUnitState: kitchenSvc.setKitchenUnitState,
    resolveOrderLocation: orders.resolveOrderLocation,
    planTrip: trips.planTrip,
    startTrip: trips.startTrip,
    completeStop: trips.completeStop,
    skipStop: trips.skipStop,
    resumeStop: trips.resumeStop,
    returnStop: trips.returnStop,
    releaseReturnedOrder: trips.releaseReturnedOrder,
    reorderStops: trips.reorderStops,
    reoptimizeTrip: trips.reoptimizeTrip,
    endTrip: trips.endTrip,
    getActiveTrip: trips.getActiveTrip,
    listTripsForDate: trips.listTripsForDate,
    listTripPayments: trips.listTripPayments,
    setDeliveryOrigin: settings.setDeliveryOrigin,
    MongoClient: mongodb.MongoClient,
    ObjectId: mongodb.ObjectId,
  };
  const migrateClient = new services.MongoClient(process.env.MONGODB_URI!);
  await migrateClient.connect();
  await services.migrateDatabase(migrateClient.db(process.env.MONGODB_DB));
  await migrateClient.close();
  customerId = await services.createCustomer(driver, {
    displayName: 'Trip Customer',
    phone: '7135550100',
    savedAddresses: [],
  });
  await services.setDeliveryOrigin(driver, {
    text: 'https://www.google.com/maps/place/Home/@29.7,-95.4,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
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

test('eligibility: unresolved, unpacked, pickup, deleted, and test orders are rejected', async () => {
  // unresolved location
  const unresolvedId = await services.createOrder(
    driver,
    orderInput({ locationText: 'Nhà của ai đó' }),
  );
  let order = await services.getOrder(unresolvedId);
  for (const item of order.items) {
    await services.setKitchenUnitState(kitchen, unresolvedId, item.itemId, 'packed');
  }
  await assert.rejects(planFor([unresolvedId]), /not eligible/);

  // not fully packed
  const unpackedId = await services.createOrder(driver, orderInput());
  await makeRoutable(unpackedId);
  await assert.rejects(planFor([unpackedId]), /not eligible/);
  await services.deleteOrders(driver, [unpackedId]);

  // pickup order
  const pickupId = await services.createOrder(
    driver,
    orderInput({ fulfillment: 'pickup', locationText: '' }),
  );
  order = await services.getOrder(pickupId);
  for (const item of order.items) {
    await services.setKitchenUnitState(kitchen, pickupId, item.itemId, 'packed');
  }
  await assert.rejects(planFor([pickupId]), /not eligible/);
  await services.deleteOrders(driver, [pickupId]);
  await services.deleteOrders(driver, [unresolvedId]);

  // test orders cannot mix into real trips
  const testOrderId = await services.createOrder(driver, orderInput({ isTest: true }));
  await makeReady(testOrderId);
  await assert.rejects(planFor([testOrderId]), /not eligible/);
  // but they can form their own test trip
  const testProposal = await planFor([testOrderId], { isTest: true });
  assert.equal(testProposal.isTest, true);
  assert.equal(testProposal.stops.length, 1);
  await services.deleteOrders(driver, [testOrderId]);
});

test('plan includes counts, money totals, and uses the configured origin', async () => {
  const a = await services.createOrder(driver, orderInput());
  const b = await services.createOrder(
    driver,
    orderInput({
      items: [
        { productSku: 'TRAY', proteinOption: 'regular', note: '', allergyFlag: false },
        {
          productSku: 'INDIVIDUAL',
          proteinOption: 'beef_only',
          note: 'no veggies',
          allergyFlag: true,
        },
      ],
    }),
  );
  await makeReady(a);
  await makeReady(b);
  const proposal = await planFor([a, b]);
  assert.equal(proposal.totals.orderCount, 2);
  assert.equal(proposal.totals.trays, 2);
  assert.equal(proposal.totals.individuals, 1);
  assert.ok(proposal.totals.outstandingCents > 0);
  assert.ok(proposal.origin.text.includes('google.com'), 'uses configured origin');
  assert.equal(proposal.provider, 'fake');
  assert.ok(proposal.optimized);
  // fake provider reorders deterministically, preserving all stops
  assert.deepEqual([...proposal.orderedIds].sort(), [a, b].sort());
  // allergy warning snapshot present
  const stopB = proposal.stops.find((stop) => stop.orderId === b)!;
  assert.ok(stopB.allergyNotes.length > 0);
  await services.deleteOrders(driver, [a, b]);
});

test('manual sequence is respected and labeled not optimized', async () => {
  const a = await services.createOrder(driver, orderInput());
  const b = await services.createOrder(driver, orderInput());
  await makeReady(a);
  await makeReady(b);
  const optimized = await planFor([a, b]);
  const reversed = [...optimized.orderedIds].reverse();
  const manual = await planFor([a, b], { manualOrder: reversed });
  assert.deepEqual(manual.orderedIds, reversed, 'manual order preserved exactly');
  assert.equal(manual.manualSequence, true);
  await services.deleteOrders(driver, [a, b]);
});

test('start trip atomically claims orders; one active trip globally', async () => {
  const a = await services.createOrder(driver, orderInput());
  await makeReady(a);
  const started = await startFor([a]);
  assert.ok(started.tripId);

  const order = await services.getOrder(a);
  assert.equal(order.state, 'assigned');
  assert.equal(order.tripId?.toString(), started.tripId);

  // second trip cannot start while one is active
  const b = await services.createOrder(driver, orderInput());
  await makeReady(b);
  await assert.rejects(startFor([b]), /already active|no longer available/);

  // duplicate start with same key replays — need same idempotency key, so test
  // the unique-index path instead: concurrent starts both fail except one
  const trip = await services.getActiveTrip();
  assert.equal(trip!._id.toString(), started.tripId);
  (globalThis as Record<string, unknown>).__tripA = started.tripId;
  (globalThis as Record<string, unknown>).__orderA = a;
  (globalThis as Record<string, unknown>).__orderB = b;
});

test('complete stop records payment, marks delivered, and is idempotent', async () => {
  const tripId = (globalThis as Record<string, unknown>).__tripA as string;
  const orderA = (globalThis as Record<string, unknown>).__orderA as string;
  let trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;
  const key = crypto.randomUUID();

  const totalCents = stop.totalCents;

  await services.completeStop(driver, {
    tripId,
    stopId: stop.stopId,
    expectedVersion: trip!.version,
    idempotencyKey: key,
    payment: { amountCents: totalCents, method: 'cash' },
    confirmUnpaid: false,
  });

  const delivered = await services.getOrder(orderA);
  assert.equal(delivered.state, 'delivered');
  assert.ok(delivered.fulfilledAt instanceof Date);
  const payments = await services.listPaymentsForOrder(new services.ObjectId(orderA));
  assert.equal(payments.length, 1);
  assert.equal(payments[0]!.tripId?.toString(), tripId, 'payment tagged with trip');

  // duplicate completion with the same key replays without duplicating payment
  const replay = await services.completeStop(driver, {
    tripId,
    stopId: stop.stopId,
    expectedVersion: trip!.version + 1,
    idempotencyKey: key,
    payment: { amountCents: totalCents, method: 'cash' },
    confirmUnpaid: false,
  });
  assert.equal(replay.replayed, true);
  const paymentsAfter = await services.listPaymentsForOrder(new services.ObjectId(orderA));
  assert.equal(paymentsAfter.length, 1, 'no duplicate payment written');

  // single-stop trip is now fully resolved → returning state
  trip = await services.getActiveTrip();
  assert.equal(trip!.status, 'returning');

  // end and clean up
  const v = trip!.version;
  await services.endTrip(driver, { tripId, expectedVersion: v });
  assert.equal(await services.getActiveTrip(), null);
  const closed = (await services.listTripsForDate(businessDate))[0]!;
  assert.equal(closed.status, 'closed');
  assert.ok(closed.endedAt instanceof Date);
});

test('unpaid and partial completions require explicit confirmation', async () => {
  const a = await services.createOrder(driver, orderInput());
  await makeReady(a);
  const started = await startFor([a]);
  const trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;

  // without confirmation, unpaid completion is rejected
  await assert.rejects(
    services.completeStop(driver, {
      tripId: started.tripId,
      stopId: stop.stopId,
      expectedVersion: trip!.version,
      idempotencyKey: crypto.randomUUID(),
      confirmUnpaid: false,
    }),
    /explicit confirmation/,
  );

  // partial payment completion succeeds with the payment recorded
  const fresh = await services.getActiveTrip();
  await services.completeStop(driver, {
    tripId: started.tripId,
    stopId: stop.stopId,
    expectedVersion: fresh!.version,
    idempotencyKey: crypto.randomUUID(),
    payment: { amountCents: 1000, method: 'zelle' },
    confirmUnpaid: true,
  });
  const order = await services.getOrder(a);
  assert.equal(order.state, 'delivered');
  const payments = await services.listPaymentsForOrder(new services.ObjectId(a));
  assert.equal(payments.length, 1);
  assert.equal(payments[0]!.cents, 1000);

  const returning = await services.getActiveTrip();
  await services.endTrip(driver, { tripId: started.tripId, expectedVersion: returning!.version });
});

test('payments from other devices during a trip affect the remaining balance', async () => {
  const a = await services.createOrder(driver, orderInput());
  await makeReady(a);
  const started = await startFor([a]);
  const trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;

  // a payment recorded elsewhere (not through the trip) — then the trip
  // completion can only collect the remaining balance
  const before = await services.getOrder(a);
  const total = stop.totalCents;
  await services.recordPayment(kitchen, {
    orderId: a,
    amountCents: total - 500,
    method: 'venmo',
    idempotencyKey: crypto.randomUUID(),
  });
  // overpaying the remainder is rejected by the ledger validation
  await assert.rejects(
    services.completeStop(driver, {
      tripId: started.tripId,
      stopId: stop.stopId,
      expectedVersion: trip!.version,
      idempotencyKey: crypto.randomUUID(),
      payment: { amountCents: total, method: 'cash' },
      confirmUnpaid: false,
    }),
    /exceed/,
  );
  // exact remainder succeeds
  const fresh = await services.getActiveTrip();
  await services.completeStop(driver, {
    tripId: started.tripId,
    stopId: stop.stopId,
    expectedVersion: fresh!.version,
    idempotencyKey: crypto.randomUUID(),
    payment: { amountCents: 500, method: 'cash' },
    confirmUnpaid: false,
  });
  const returning = await services.getActiveTrip();
  await services.endTrip(driver, { tripId: started.tripId, expectedVersion: returning!.version });
  void before;
});

test('skip, resume, return, and kitchen-review release lifecycle', async () => {
  const a = await services.createOrder(driver, orderInput());
  const b = await services.createOrder(driver, orderInput());
  await makeReady(a);
  await makeReady(b);
  const started = await startFor([a, b]);
  const trip = await services.getActiveTrip();
  const stops = trip!.stops;
  const first = stops[0]!;
  const second = stops[1]!;

  // skip then resume the first stop
  await services.skipStop(driver, {
    tripId: started.tripId,
    stopId: first.stopId,
    expectedVersion: trip!.version,
    reason: 'chưa ai nhà',
  });
  let current = await services.getActiveTrip();
  assert.equal(current!.stops.find((s) => s.stopId === first.stopId)!.status, 'skipped');
  await services.resumeStop(driver, {
    tripId: started.tripId,
    stopId: first.stopId,
    expectedVersion: current!.version,
  });
  current = await services.getActiveTrip();
  assert.equal(current!.stops.find((s) => s.stopId === first.stopId)!.status, 'pending');

  // return the second stop — requires a reason
  await assert.rejects(
    services.returnStop(driver, {
      tripId: started.tripId,
      stopId: second.stopId,
      expectedVersion: current!.version,
      exceptionType: 'customer_unavailable',
      reason: '',
    }),
    /reason/,
  );
  current = await services.getActiveTrip();
  await services.returnStop(driver, {
    tripId: started.tripId,
    stopId: second.stopId,
    expectedVersion: current!.version,
    exceptionType: 'customer_unavailable',
    reason: 'khách không có nhà',
  });
  const returnedOrder = await services.getOrder(second.orderId.toString() === b ? b : b);
  assert.equal(returnedOrder.state, 'open', 'order released from trip');
  assert.equal(returnedOrder.tripId, undefined);
  assert.ok(returnedOrder.deliveryReturn, 'marked for kitchen review');

  // returned orders are NOT eligible for trips until released
  // complete the first stop, end the trip
  current = await services.getActiveTrip();
  await services.completeStop(driver, {
    tripId: started.tripId,
    stopId: first.stopId,
    expectedVersion: current!.version,
    idempotencyKey: crypto.randomUUID(),
    payment: { amountCents: first.totalCents, method: 'cash' },
    confirmUnpaid: false,
  });
  current = await services.getActiveTrip();
  assert.equal(current!.status, 'returning');
  await services.endTrip(driver, { tripId: started.tripId, expectedVersion: current!.version });

  // after release, the order becomes eligible again
  await assert.rejects(planFor([b]), /not eligible/);
  await services.releaseReturnedOrder(driver, b);
  const released = await services.getOrder(b);
  assert.equal(released.deliveryReturn, undefined);
  const proposal = await planFor([b]);
  assert.equal(proposal.stops.length, 1);
  // clean up: don't actually start, delete
  await services.deleteOrders(driver, [b]);
});

test('reorder validation and reoptimization preserve completed stops', async () => {
  const ids = [];
  for (let index = 0; index < 3; index += 1) {
    const id = await services.createOrder(driver, orderInput());
    await makeReady(id);
    ids.push(id);
  }
  const started = await startFor(ids);
  const trip = await services.getActiveTrip();
  const stops = trip!.stops;

  // complete the first stop
  await services.completeStop(driver, {
    tripId: started.tripId,
    stopId: stops[0]!.stopId,
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
    payment: { amountCents: stops[0]!.totalCents, method: 'cash' },
    confirmUnpaid: false,
  });

  // invalid permutation rejected
  let current = await services.getActiveTrip();
  await assert.rejects(
    services.reorderStops(driver, {
      tripId: started.tripId,
      orderedStopIds: [stops[1]!.stopId],
      expectedVersion: current!.version,
    }),
    /exactly once/,
  );

  // valid permutation of the two remaining stops
  const remaining = current!.stops.filter((s) => s.status === 'pending');
  const reversed = remaining.map((s) => s.stopId).reverse();
  await services.reorderStops(driver, {
    tripId: started.tripId,
    orderedStopIds: reversed,
    expectedVersion: current!.version,
  });
  current = await services.getActiveTrip();
  const seq = [...current!.stops].sort((a, b) => a.sequence - b.sequence);
  const unresolvedSorted = seq.filter((s) => s.status === 'pending');
  assert.deepEqual(
    unresolvedSorted.map((s) => s.stopId),
    reversed,
    'manual permutation applied',
  );
  // completed stop untouched
  assert.equal(current!.stops.find((s) => s.stopId === stops[0]!.stopId)!.status, 'delivered');

  // reoptimize — completed stop still preserved
  await services.reoptimizeTrip(driver, {
    tripId: started.tripId,
    expectedVersion: current!.version,
  });
  current = await services.getActiveTrip();
  assert.equal(current!.stops.find((s) => s.stopId === stops[0]!.stopId)!.status, 'delivered');
  assert.equal(
    current!.stops.filter((s) => s.status === 'pending').length,
    2,
    'pending stops retained through reoptimization',
  );

  // finish: complete remaining, end trip
  for (const stop of current!.stops.filter((s) => s.status === 'pending')) {
    const fresh = await services.getActiveTrip();
    await services.completeStop(driver, {
      tripId: started.tripId,
      stopId: stop.stopId,
      expectedVersion: fresh!.version,
      idempotencyKey: crypto.randomUUID(),
      payment: { amountCents: stop.totalCents, method: 'cash' },
      confirmUnpaid: false,
    });
  }
  const returning = await services.getActiveTrip();
  await services.endTrip(driver, { tripId: started.tripId, expectedVersion: returning!.version });
});

test('second trip same day; new orders never join an active trip; trip payments tracked', async () => {
  const tripsBefore = await services.listTripsForDate(businessDate);
  const closedCount = tripsBefore.filter((trip) => trip.status === 'closed').length;
  assert.ok(closedCount >= 3, 'multiple sequential trips closed today');

  const a = await services.createOrder(driver, orderInput());
  await makeReady(a);
  const started = await startFor([a]);

  // new order becomes ready during the active trip — not auto-added
  const late = await services.createOrder(driver, orderInput());
  await makeReady(late);
  const active = await services.getActiveTrip();
  assert.equal(active!.stops.length, 1, 'active trip unchanged by new ready orders');

  // trip payment tagged and queryable for history
  const stop = active!.stops[0]!;
  await services.completeStop(driver, {
    tripId: started.tripId,
    stopId: stop.stopId,
    expectedVersion: active!.version,
    idempotencyKey: crypto.randomUUID(),
    payment: { amountCents: stop.totalCents, method: 'zelle' },
    confirmUnpaid: false,
  });
  const tripPayments = await services.listTripPayments(started.tripId);
  assert.equal(tripPayments.length, 1);
  assert.equal(tripPayments[0]!.method, 'zelle');

  const returning = await services.getActiveTrip();
  await services.endTrip(driver, { tripId: started.tripId, expectedVersion: returning!.version });

  // trip numbers unique and sequential-ish
  const all = await services.listTripsForDate(businessDate);
  const numbers = new Set(all.map((trip) => trip.tripNumber));
  assert.equal(numbers.size, all.length, 'trip numbers unique');
  await services.deleteOrders(driver, [late]);
});

test('end refuses unresolved stops', async () => {
  const a = await services.createOrder(driver, orderInput());
  const b = await services.createOrder(driver, orderInput());
  await makeReady(a);
  await makeReady(b);
  const started = await startFor([a, b]);
  const trip = await services.getActiveTrip();
  await assert.rejects(
    services.endTrip(driver, { tripId: started.tripId, expectedVersion: trip!.version }),
    /pending|remaining|Deliver/,
  );
  // clean up: return both stops then end
  for (const stop of trip!.stops) {
    const fresh = await services.getActiveTrip();
    await services.returnStop(driver, {
      tripId: started.tripId,
      stopId: stop.stopId,
      expectedVersion: fresh!.version,
      exceptionType: 'returned',
      reason: 'test cleanup',
    });
  }
  const returning = await services.getActiveTrip();
  await services.endTrip(driver, { tripId: started.tripId, expectedVersion: returning!.version });
  const orderA = await services.getOrder(a);
  assert.ok(orderA.deliveryReturn, 'returned orders carry review marker');
  await services.releaseReturnedOrder(driver, a);
  await services.releaseReturnedOrder(driver, b);
  await services.deleteOrders(driver, [a, b]);
});

test('missing credentials fall back to explicitly labeled manual sequence', async () => {
  // No ROUTING_PROVIDER and no Google key → manual provider, never invented estimates.
  const originalProvider = process.env.ROUTING_PROVIDER;
  const originalKey = process.env.GOOGLE_MAPS_SERVER_KEY;
  delete process.env.ROUTING_PROVIDER;
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
  try {
    const a = await services.createOrder(driver, orderInput());
    await makeReady(a);
    const proposal = await services.planTrip(driver, {
      businessDate,
      orderIds: [a],
      isTest: false,
    });
    assert.equal(proposal.provider, 'manual');
    assert.equal(proposal.optimized, false);
    assert.equal(proposal.manualSequence, true);
    assert.equal(proposal.totalDistanceMeters, null, 'manual fallback never invents distance');
    assert.equal(proposal.totalDurationSeconds, null, 'manual fallback never invents duration');
    // cleanup: release the order claim state by deleting it
    await services.deleteOrders(driver, [a]);
  } finally {
    process.env.ROUTING_PROVIDER = originalProvider;
    if (originalKey) process.env.GOOGLE_MAPS_SERVER_KEY = originalKey;
  }
});
