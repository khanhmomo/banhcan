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
  previewDeleteOrders: typeof import('../../src/server/services/deletion.ts').previewDeleteOrders;
  restoreOrders: typeof import('../../src/server/services/deletion.ts').restoreOrders;
  permanentDeleteOrders: typeof import('../../src/server/services/deletion.ts').permanentDeleteOrders;
  recordPayment: typeof import('../../src/server/services/payments.ts').recordPayment;
  listPaymentsForOrder: typeof import('../../src/server/services/payments.ts').listPaymentsForOrder;
  setKitchenUnitState: typeof import('../../src/server/services/kitchen.ts').setKitchenUnitState;
  resolveOrderLocation: typeof import('../../src/server/services/orders.ts').resolveOrderLocation;
  planTrip: typeof import('../../src/server/services/trips.ts').planTrip;
  startTrip: typeof import('../../src/server/services/trips.ts').startTrip;
  completeStopOrder: typeof import('../../src/server/services/trips.ts').completeStopOrder;
  returnStopOrder: typeof import('../../src/server/services/trips.ts').returnStopOrder;
  cancelTrip: typeof import('../../src/server/services/trips.ts').cancelTrip;
  endTrip: typeof import('../../src/server/services/trips.ts').endTrip;
  deleteTrips: typeof import('../../src/server/services/trips.ts').deleteTrips;
  restoreTrips: typeof import('../../src/server/services/trips.ts').restoreTrips;
  permanentDeleteTrips: typeof import('../../src/server/services/trips.ts').permanentDeleteTrips;
  listDeletedTrips: typeof import('../../src/server/services/trips.ts').listDeletedTrips;
  getActiveTrip: typeof import('../../src/server/services/trips.ts').getActiveTrip;
  listTripsForDate: typeof import('../../src/server/services/trips.ts').listTripsForDate;
  listTripPayments: typeof import('../../src/server/services/trips.ts').listTripPayments;
  dailyReport: typeof import('../../src/server/services/reports.ts').dailyReport;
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

async function makeRoutable(orderId: string, lat = 29.76, lng = -95.36) {
  const order = await services.getOrder(orderId);
  await services.resolveOrderLocation(driver, orderId, {
    text: `https://www.google.com/maps/place/X/@${lat},${lng},17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M`,
    confirmManual: true,
    saveAsLocationName: '',
    expectedVersion: order.version,
  });
}

async function makeReady(orderId: string, lat?: number, lng?: number) {
  await makeRoutable(orderId, lat, lng);
  const order = await services.getOrder(orderId);
  for (const item of order.items) {
    await services.setKitchenUnitState(kitchen, orderId, item.itemId, 'packed');
  }
}

async function startFor(orderIds: string[]) {
  const proposal = await services.planTrip(driver, {
    businessDate,
    orderIds,
  });
  return services.startTrip(driver, {
    businessDate,
    orderedIds: proposal.orderedIds,
    routeMetadata: {
      provider: proposal.provider,
      optimized: proposal.optimized,
      totalDistanceMeters: proposal.totalDistanceMeters,
      totalDurationSeconds: proposal.totalDurationSeconds,
      polyline: proposal.polyline,
      manualOverride: proposal.manualSequence,
    },
    creationIdempotencyKey: crypto.randomUUID(),
  });
}

async function freshOrder() {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id);
  return id;
}

/** End whatever trip is active by returning all unresolved entries — test cleanup. */
async function forceEndActiveTrip() {
  const trip = await services.getActiveTrip();
  if (!trip) return;
  for (const stop of trip.stops) {
    for (const entry of stop.orders) {
      if (entry.status !== 'pending') continue;
      const fresh = await services.getActiveTrip();
      if (!fresh) break;
      await services.returnStopOrder(driver, {
        tripId: trip._id.toString(),
        stopId: stop.stopId,
        orderId: entry.orderId.toString(),
        expectedVersion: fresh.version,
        exceptionType: 'customer_unavailable',
        reason: 'test cleanup',
      });
    }
  }
  const returning = await services.getActiveTrip();
  if (returning) {
    await services.endTrip(driver, {
      tripId: returning._id.toString(),
      expectedVersion: returning.version,
    });
  }
}

before(async () => {
  replset = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_deletion_trips_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';
  process.env.ROUTING_PROVIDER = 'fake';

  const [
    schema,
    customers,
    orders,
    payments,
    kitchenSvc,
    deletion,
    trips,
    reports,
    settings,
    mongodb,
  ] = await Promise.all([
    import('../../src/server/db/schema.ts'),
    import('../../src/server/services/customers.ts'),
    import('../../src/server/services/orders.ts'),
    import('../../src/server/services/payments.ts'),
    import('../../src/server/services/kitchen.ts'),
    import('../../src/server/services/deletion.ts'),
    import('../../src/server/services/trips.ts'),
    import('../../src/server/services/reports.ts'),
    import('../../src/server/services/settings.ts'),
    import('mongodb'),
  ]);
  services = {
    migrateDatabase: schema.migrateDatabase,
    createCustomer: customers.createCustomer,
    createOrder: orders.createOrder,
    getOrder: orders.getOrder,
    deleteOrders: deletion.deleteOrders,
    previewDeleteOrders: deletion.previewDeleteOrders,
    restoreOrders: deletion.restoreOrders,
    permanentDeleteOrders: deletion.permanentDeleteOrders,
    recordPayment: payments.recordPayment,
    listPaymentsForOrder: payments.listPaymentsForOrder,
    setKitchenUnitState: kitchenSvc.setKitchenUnitState,
    resolveOrderLocation: orders.resolveOrderLocation,
    planTrip: trips.planTrip,
    startTrip: trips.startTrip,
    completeStopOrder: trips.completeStopOrder,
    returnStopOrder: trips.returnStopOrder,
    cancelTrip: trips.cancelTrip,
    endTrip: trips.endTrip,
    deleteTrips: trips.deleteTrips,
    restoreTrips: trips.restoreTrips,
    permanentDeleteTrips: trips.permanentDeleteTrips,
    listDeletedTrips: trips.listDeletedTrips,
    getActiveTrip: trips.getActiveTrip,
    listTripsForDate: trips.listTripsForDate,
    listTripPayments: trips.listTripPayments,
    dailyReport: reports.dailyReport,
    setDeliveryOrigin: settings.setDeliveryOrigin,
    MongoClient: mongodb.MongoClient,
    ObjectId: mongodb.ObjectId,
  };
  const migrateClient = new services.MongoClient(process.env.MONGODB_URI!);
  await migrateClient.connect();
  await services.migrateDatabase(migrateClient.db(process.env.MONGODB_DB));
  await migrateClient.close();
  customerId = await services.createCustomer(driver, {
    displayName: 'Deletion Trip Test',
    phone: '7135550199',
    savedAddresses: [],
  });
  await services.setDeliveryOrigin(driver, {
    text: 'https://www.google.com/maps/place/Home/@29.72,-95.55,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
  });
});

after(async () => {
  if (globalThis.__banhCanMongoClientPromise) {
    const client = await globalThis.__banhCanMongoClientPromise;
    await client.close();
    globalThis.__banhCanMongoClientPromise = undefined;
  }
  await replset.stop();
});

// ---------------------------------------------------------------------------
// 1. Deletion with no trip — trivially allowed
// ---------------------------------------------------------------------------
test('deletion: order with no trip deletes cleanly', async () => {
  const id = await freshOrder();
  const result = await services.deleteOrders(driver, [id]);
  assert.equal(result.deletedCount, 1);
  const order = await services.getOrder(id);
  assert.ok(order.deletedAt);
  await services.permanentDeleteOrders(driver, [id]);
});

// ---------------------------------------------------------------------------
// 2. Deletion in an ACTIVE trip — stop auto-canceled, trip continues
// ---------------------------------------------------------------------------
test('deletion: order in an active trip is safely removed from the trip', async () => {
  const a = await freshOrder();
  const b = await freshOrder();
  const started = await startFor([a, b]);
  const tripBefore = await services.getActiveTrip();
  assert.equal(tripBefore!.status, 'active');

  // deleting one of two orders must succeed and cancel only its stop
  const result = await services.deleteOrders(driver, [a]);
  assert.equal(result.deletedCount, 1, 'deletion never blocked');

  const client = new services.MongoClient(process.env.MONGODB_URI!);
  await client.connect();
  const tripAfter = await client
    .db(process.env.MONGODB_DB)
    .collection('trips')
    .findOne({ _id: new services.ObjectId(started.tripId) });
  await client.close();

  assert.equal(tripAfter!.status, 'active', 'trip continues with remaining orders');
  const entries = tripAfter!.stops.flatMap((stop: { orders: Array<{ orderId: { toString(): string }; status: string; exceptionType?: string }> }) => stop.orders);
  const entryA = entries.find(
    (entry: { orderId: { toString(): string } }) => entry.orderId.toString() === a,
  )!;
  const entryB = entries.find(
    (entry: { orderId: { toString(): string } }) => entry.orderId.toString() === b,
  )!;
  assert.equal(entryA.status, 'canceled', 'deleted order entry canceled');
  assert.equal(entryA.exceptionType, 'orderDeleted');
  assert.equal(entryB.status, 'pending', 'other order untouched');

  // the deleted order itself is released: state reset to open, trip cleared,
  // so restoration never resurrects a broken assignment
  const deletedA = await services.getOrder(a);
  assert.equal(deletedA.state, 'open');
  assert.equal(deletedA.tripId, undefined);
  await services.restoreOrders(driver, [a]);
  const restoredA = await services.getOrder(a);
  assert.equal(restoredA.state, 'open', 'restored order returns cleanly to the queue');
  assert.equal(restoredA.tripId, undefined);
  assert.equal(restoredA.deletedAt, undefined);
  await services.deleteOrders(driver, [a]); // back to trash for cleanup

  // preview flags live-trip membership informationally, without blocking
  const preview = await services.previewDeleteOrders([b]);
  assert.equal(preview.rows[0]!.activeTripNumber != null, true);
  assert.equal(preview.deletableCount, 1, 'still deletable');

  await forceEndActiveTrip();
  await services.deleteOrders(driver, [b]);
  await services.permanentDeleteOrders(driver, [a, b]);
});

// ---------------------------------------------------------------------------
// 3. Deleting the LAST unresolved stop moves the trip to returning
// ---------------------------------------------------------------------------
test('deletion: removing the final unresolved stop moves trip to returning', async () => {
  const a = await freshOrder();
  await startFor([a]);
  await services.deleteOrders(driver, [a]);
  const trip = await services.getActiveTrip();
  assert.equal(trip!.status, 'returning', 'no unresolved stops left');
  await services.endTrip(driver, {
    tripId: trip!._id.toString(),
    expectedVersion: trip!.version,
  });
  await services.permanentDeleteOrders(driver, [a]);
});

// ---------------------------------------------------------------------------
// 4. Deletion in a RETURNING trip — same safe resolution
// ---------------------------------------------------------------------------
test('deletion: order in a returning trip deletes cleanly', async () => {
  const a = await freshOrder();
  const b = await freshOrder();
  const started = await startFor([a, b]);
  // complete stop A so we can reach returning after canceling B via deletion
  let trip = await services.getActiveTrip();
  const stopA = trip!.stops.find((stop) => stop.orders.some((entry) => entry.orderId.toString() === a))!;
  await services.completeStopOrder(driver, {
    tripId: started.tripId,
    stopId: stopA.stopId,
    orderId: a,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  // delete B — the only remaining stop → trip becomes returning
  await services.deleteOrders(driver, [b]);
  trip = await services.getActiveTrip();
  assert.equal(trip!.status, 'returning');

  // completed delivery of A is NOT modified
  const orderA = await services.getOrder(a);
  assert.equal(orderA.state, 'delivered');
  const payments = await services.listPaymentsForOrder(new services.ObjectId(a));
  assert.equal(payments.length, 1, 'payment event preserved');

  await services.endTrip(driver, {
    tripId: trip!._id.toString(),
    expectedVersion: trip!.version,
  });
  await services.deleteOrders(driver, [a]);
  await services.permanentDeleteOrders(driver, [a, b]);
});

// ---------------------------------------------------------------------------
// 5. Deletion after trip CLOSED — plain deletion, trip history intact
// ---------------------------------------------------------------------------
test('deletion: orders of a closed trip delete freely; trip record preserved', async () => {
  const a = await freshOrder();
  const started = await startFor([a]);
  const trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;
  const targetEntry = stop.orders.find((entry) => entry.status === 'pending')!;
  await services.completeStopOrder(driver, {
    tripId: started.tripId,
    stopId: stop.stopId,
    orderId: targetEntry.orderId.toString(),
    outcome: 'delivered_paid',
    paymentMethod: 'zelle',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const returning = await services.getActiveTrip();
  await services.endTrip(driver, {
    tripId: started.tripId,
    expectedVersion: returning!.version,
  });

  const result = await services.deleteOrders(driver, [a]);
  assert.equal(result.deletedCount, 1);
  const trips = await services.listTripsForDate(businessDate);
  assert.ok(
    trips.some((candidate) => candidate._id.toString() === started.tripId),
    'closed trip record intact',
  );
  const payments = await services.listPaymentsForOrder(new services.ObjectId(a));
  assert.equal(payments.length, 1, 'payment events preserved');
  await services.permanentDeleteOrders(driver, [a]);
});

// ---------------------------------------------------------------------------
// 6. cancelTrip — releases unresolved orders, preserves completions/payments
// ---------------------------------------------------------------------------
test('cancelTrip: releases unresolved orders, preserves deliveries and payments', async () => {
  const a = await freshOrder();
  const b = await freshOrder();
  const started = await startFor([a, b]);
  let trip = await services.getActiveTrip();

  // complete stop A with a payment first
  const stopA = trip!.stops.find((stop) => stop.orders.some((entry) => entry.orderId.toString() === a))!;
  await services.completeStopOrder(driver, {
    tripId: started.tripId,
    stopId: stopA.stopId,
    orderId: a,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });

  trip = await services.getActiveTrip();
  await services.cancelTrip(driver, {
    tripId: started.tripId,
    expectedVersion: trip!.version,
    reason: 'test cancellation',
  });

  // trip canceled, no active trip remains
  assert.equal(await services.getActiveTrip(), null);
  const trips = await services.listTripsForDate(businessDate);
  const canceled = trips.find((candidate) => candidate._id.toString() === started.tripId)!;
  assert.equal(canceled.status, 'canceled');
  assert.ok(canceled.endedAt instanceof Date);

  // order B released to open, never delivered, no trip reference
  const orderB = await services.getOrder(b);
  assert.equal(orderB.state, 'open');
  assert.equal(orderB.tripId, undefined);
  assert.equal(orderB.deliveryReturn, undefined, 'no kitchen-review implication');

  // order A delivery + payment untouched
  const orderA = await services.getOrder(a);
  assert.equal(orderA.state, 'delivered');
  const payments = await services.listPaymentsForOrder(new services.ObjectId(a));
  assert.equal(payments.length, 1);

  // idempotent — a second cancel is a no-op, state unchanged
  await services.cancelTrip(driver, {
    tripId: started.tripId,
    expectedVersion: canceled.version + 1,
    reason: 'idempotency check',
  });
  assert.equal((await services.getOrder(b)).state, 'open');

  await services.deleteOrders(driver, [a, b]);
  await services.permanentDeleteOrders(driver, [a, b]);
});

// ---------------------------------------------------------------------------
// 7. Trip deletion: separate from orders, restorable, reversible in history
// ---------------------------------------------------------------------------
test('trip deletion: hides from history without touching orders or payments', async () => {
  const a = await freshOrder();
  const started = await startFor([a]);
  const trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;
  const targetEntry = stop.orders.find((entry) => entry.status === 'pending')!;
  await services.completeStopOrder(driver, {
    tripId: started.tripId,
    stopId: stop.stopId,
    orderId: targetEntry.orderId.toString(),
    outcome: 'delivered_paid',
    paymentMethod: 'zelle',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const returning = await services.getActiveTrip();
  await services.endTrip(driver, {
    tripId: started.tripId,
    expectedVersion: returning!.version,
  });
  assert.ok(
    (await services.listTripsForDate(businessDate)).some(
      (candidate) => candidate._id.toString() === started.tripId,
    ),
  );

  // active trips cannot be deleted — guard on a fresh active trip
  const c = await freshOrder();
  const activeStarted = await startFor([c]);
  await assert.rejects(services.deleteTrips(driver, [activeStarted.tripId]), /hoạt động|[Aa]ctive/);
  const activeTrip = await services.getActiveTrip();
  await services.cancelTrip(driver, {
    tripId: activeStarted.tripId,
    expectedVersion: activeTrip!.version,
    reason: 'test cleanup',
  });

  // delete the closed trip
  await services.deleteTrips(driver, [started.tripId]);
  assert.ok(
    !(await services.listTripsForDate(businessDate)).some(
      (candidate) => candidate._id.toString() === started.tripId,
    ),
    'removed from normal history',
  );
  assert.ok(
    (await services.listDeletedTrips()).some(
      (candidate) => candidate._id.toString() === started.tripId,
    ),
    'visible in trash',
  );

  // order and payment untouched
  const orderA = await services.getOrder(a);
  assert.equal(orderA.state, 'delivered');
  assert.ok(orderA.tripId, 'historical trip reference preserved on order');
  const payments = await services.listPaymentsForOrder(new services.ObjectId(a));
  assert.equal(payments.length, 1);
  const tripPayments = await services.listTripPayments(started.tripId);
  assert.equal(tripPayments.length, 1, 'trip payment records intact');

  // restore brings it back
  await services.restoreTrips(driver, [started.tripId]);
  assert.ok(
    (await services.listTripsForDate(businessDate)).some(
      (candidate) => candidate._id.toString() === started.tripId,
    ),
  );

  // permanent deletion requires trash first; removes only the trip document
  await services.deleteTrips(driver, [started.tripId]);
  await services.permanentDeleteTrips(driver, [started.tripId]);
  const orderAfter = await services.getOrder(a);
  assert.equal(orderAfter.state, 'delivered', 'delivery status never modified');
  assert.equal(
    (await services.listPaymentsForOrder(new services.ObjectId(a))).length,
    1,
    'payment events never deleted',
  );
  // canceled active-trip cleanup
  await services.deleteTrips(driver, [activeStarted.tripId]);
  await services.permanentDeleteTrips(driver, [activeStarted.tripId]);
  await services.deleteOrders(driver, [a, c]);
  await services.permanentDeleteOrders(driver, [a, c]);
});

// ---------------------------------------------------------------------------
// 8. Financial consistency: deleting a trip alone never changes revenue
// ---------------------------------------------------------------------------
test('financial consistency: trip deletion does not change order revenue', async () => {
  const reportDate = '2026-12-25';
  const id = await services.createOrder(driver, orderInput({ businessDate: reportDate }));
  await makeReady(id);
  const proposal = await services.planTrip(driver, {
    businessDate: reportDate,
    orderIds: [id],
  });
  const started = await services.startTrip(driver, {
    businessDate: reportDate,
    orderedIds: proposal.orderedIds,
    routeMetadata: {
      provider: proposal.provider,
      optimized: proposal.optimized,
      totalDistanceMeters: proposal.totalDistanceMeters,
      totalDurationSeconds: proposal.totalDurationSeconds,
      polyline: proposal.polyline,
      manualOverride: proposal.manualSequence,
    },
    creationIdempotencyKey: crypto.randomUUID(),
  });
  const trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;
  const targetEntry = stop.orders.find((entry) => entry.status === 'pending')!;
  await services.completeStopOrder(driver, {
    tripId: started.tripId,
    stopId: stop.stopId,
    orderId: targetEntry.orderId.toString(),
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const returning = await services.getActiveTrip();
  await services.endTrip(driver, {
    tripId: started.tripId,
    expectedVersion: returning!.version,
  });

  const before = await services.dailyReport(reportDate);
  await services.deleteTrips(driver, [started.tripId]);
  const after = await services.dailyReport(reportDate);
  assert.equal(after.bookedCents, before.bookedCents, 'booked revenue unchanged');
  assert.equal(after.totalReceiptsCents, before.totalReceiptsCents, 'receipts unchanged');

  // deleting the ORDER does recalculate
  await services.deleteOrders(driver, [id]);
  const afterOrderDelete = await services.dailyReport(reportDate);
  assert.equal(afterOrderDelete.bookedCents, 0, 'order deletion recalculates reports');
  await services.restoreOrders(driver, [id]);
  const restored = await services.dailyReport(reportDate);
  assert.equal(restored.bookedCents, before.bookedCents, 'restore exactly recalculates');

  await services.permanentDeleteTrips(driver, [started.tripId]);
  await services.deleteOrders(driver, [id]);
  await services.permanentDeleteOrders(driver, [id]);
});

// ---------------------------------------------------------------------------
// 9. Mixed bulk selection — everything deletes, live stops resolve safely
// ---------------------------------------------------------------------------
test('mixed bulk deletion: plain orders and in-trip orders all delete in one batch', async () => {
  const plain = await freshOrder();
  const inTrip = await freshOrder();
  await startFor([inTrip]);

  const result = await services.deleteOrders(driver, [plain, inTrip]);
  assert.equal(result.deletedCount, 2, 'entire mixed batch deletes');

  const trip = await services.getActiveTrip();
  assert.equal(trip!.status, 'returning', 'trip resolved by the deletion');
  await services.endTrip(driver, {
    tripId: trip!._id.toString(),
    expectedVersion: trip!.version,
  });
  await services.permanentDeleteOrders(driver, [plain, inTrip]);
});
