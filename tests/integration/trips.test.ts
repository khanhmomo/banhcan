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
  completeStopOrder: typeof import('../../src/server/services/trips.ts').completeStopOrder;
  deferStopOrders: typeof import('../../src/server/services/trips.ts').deferStopOrders;
  returnStopOrder: typeof import('../../src/server/services/trips.ts').returnStopOrder;
  releaseReturnedOrder: typeof import('../../src/server/services/trips.ts').releaseReturnedOrder;
  reorderStops: typeof import('../../src/server/services/trips.ts').reorderStops;
  reoptimizeTrip: typeof import('../../src/server/services/trips.ts').reoptimizeTrip;
  endTrip: typeof import('../../src/server/services/trips.ts').endTrip;
  cancelTrip: typeof import('../../src/server/services/trips.ts').cancelTrip;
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

function locationUrl(lat: number, lng: number, placeId: string) {
  return `https://www.google.com/maps/place/X/@${lat},${lng},17z/data=!3m1!4b1!4m2!3m1!1s${placeId}`;
}

// Location A: the shared pickup point (e.g. Chợ Tân Bình)
const LOC_A = { lat: 29.76, lng: -95.36, placeId: 'ChIJd8BlQ2bQI4cRLm2VnKjVk3M' };
const LOC_B = { lat: 29.7, lng: -95.42, placeId: 'ChIJLocationBxxxxxxxxxxxxxx' };

async function makeRoutable(
  orderId: string,
  loc: { lat: number; lng: number; placeId: string } = LOC_A,
) {
  const order = await services.getOrder(orderId);
  await services.resolveOrderLocation(driver, orderId, {
    text: locationUrl(loc.lat, loc.lng, loc.placeId),
    confirmManual: true,
    saveAsLocationName: '',
    expectedVersion: order.version,
  });
}

async function makeReady(
  orderId: string,
  loc: { lat: number; lng: number; placeId: string } = LOC_A,
) {
  await makeRoutable(orderId, loc);
  const order = await services.getOrder(orderId);
  for (const item of order.items) {
    await services.setKitchenUnitState(kitchen, orderId, item.itemId, 'packed');
  }
  return services.getOrder(orderId);
}

async function planFor(orderIds: string[], extra: Record<string, unknown> = {}) {
  return services.planTrip(driver, { businessDate, orderIds, ...extra });
}

async function startFor(orderIds: string[], extra: Record<string, unknown> = {}) {
  const proposal = await planFor(orderIds);
  const started = await services.startTrip(driver, {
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
    ...extra,
  });
  return { ...started, proposal };
}

async function endActiveTrip() {
  const active = await services.getActiveTrip();
  if (!active) return;
  try {
    await services.endTrip(driver, {
      tripId: active._id.toString(),
      expectedVersion: active.version,
    });
    return;
  } catch {
    // fall through to cancellation
  }
  const again = await services.getActiveTrip();
  if (again) {
    await services.cancelTrip(driver, {
      tripId: again._id.toString(),
      expectedVersion: again.version,
      reason: 'test cleanup',
    });
  }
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
    completeStopOrder: trips.completeStopOrder,
    deferStopOrders: trips.deferStopOrders,
    returnStopOrder: trips.returnStopOrder,
    releaseReturnedOrder: trips.releaseReturnedOrder,
    reorderStops: trips.reorderStops,
    reoptimizeTrip: trips.reoptimizeTrip,
    endTrip: trips.endTrip,
    cancelTrip: trips.cancelTrip,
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

test('eligibility: unresolved, unpacked, pickup orders are rejected', async () => {
  const unresolvedId = await services.createOrder(
    driver,
    orderInput({ locationText: 'Nhà của ai đó' }),
  );
  const order = await services.getOrder(unresolvedId);
  for (const item of order.items) {
    await services.setKitchenUnitState(kitchen, unresolvedId, item.itemId, 'packed');
  }
  await assert.rejects(planFor([unresolvedId]), /not eligible/);

  const unpackedId = await services.createOrder(driver, orderInput());
  await makeRoutable(unpackedId);
  await assert.rejects(planFor([unpackedId]), /not eligible/);
  await services.deleteOrders(driver, [unpackedId]);

  const pickupId = await services.createOrder(
    driver,
    orderInput({ fulfillment: 'pickup', locationText: '' }),
  );
  await assert.rejects(planFor([pickupId]), /not eligible/);
  await services.deleteOrders(driver, [pickupId]);
  await services.deleteOrders(driver, [unresolvedId]);
});

test('grouping: orders at the same location merge into one stop', async () => {
  // The Chợ Tân Bình scenario: five customers, same pickup location.
  const ids: string[] = [];
  for (let index = 0; index < 5; index += 1) {
    const id = await services.createOrder(driver, orderInput());
    await makeReady(id, LOC_A);
    ids.push(id);
  }
  const proposal = await planFor(ids);
  assert.equal(proposal.stops.length, 1, 'one physical location = one stop');
  assert.equal(proposal.stops[0]!.orders.length, 5, 'all five orders at the stop');
  assert.equal(proposal.totals.orderCount, 5);

  // A sixth order at a distinct location creates a second stop.
  const other = await services.createOrder(driver, orderInput());
  await makeReady(other, LOC_B);
  const proposal2 = await planFor([...ids, other]);
  assert.equal(proposal2.stops.length, 2, 'distinct locations never merge');
  assert.equal(proposal2.totals.orderCount, 6);
  const stopSizes = proposal2.stops.map((stop) => stop.orders.length).sort();
  assert.deepEqual(stopSizes, [1, 5]);
  await services.deleteOrders(driver, [...ids, other]);
});

test('grouping: different placeIds at close coordinates do not merge', async () => {
  // Two adjacent-but-distinct pickup points must never merge.
  const a = await services.createOrder(driver, orderInput());
  await makeReady(a, LOC_A);
  // Same area, ~10m away, different placeId — coordinates round differently
  // at 4 decimals, so keys must diverge.
  const b = await services.createOrder(driver, orderInput());
  await makeReady(b, { lat: 29.7601, lng: -95.3601, placeId: 'ChIJNeighborDifferentxxxxx' });
  const proposal = await planFor([a, b]);
  assert.equal(proposal.stops.length, 2, 'distinct placeIds are distinct stops');
  await services.deleteOrders(driver, [a, b]);
});

test('start: orders claimed atomically, stops snapshot grouped orders', async () => {
  const a = await services.createOrder(driver, orderInput());
  const b = await services.createOrder(driver, orderInput());
  await makeReady(a, LOC_A);
  await makeReady(b, LOC_A);
  const { tripId, proposal } = await startFor([a, b]);
  const trip = await services.getActiveTrip();
  assert.ok(trip);
  assert.equal(trip!._id.toString(), tripId);
  assert.equal(trip!.stops.length, 1);
  assert.equal(trip!.stops[0]!.orders.length, 2);
  assert.equal(trip!.originSnapshot.text, proposal.origin.text);

  for (const id of [a, b]) {
    const order = await services.getOrder(id);
    assert.equal(order.state, 'assigned');
    assert.equal(order.tripId?.toString(), tripId);
  }

  // The same order cannot join a second trip while assigned.
  const c = await services.createOrder(driver, orderInput());
  await makeReady(c, LOC_B);
  await assert.rejects(planFor([a, c]), /not eligible/);
  await services.deleteOrders(driver, [c]);
  await endActiveTrip();
  await services.deleteOrders(driver, [a, b]);
});

test('complete paid: collects exact balance, no duplicate when prepaid', async () => {
  const prepaid = await services.createOrder(driver, orderInput());
  const unpaid = await services.createOrder(driver, orderInput());
  await makeReady(prepaid, LOC_A);
  await makeReady(unpaid, LOC_B);

  // Prepay the first order in full.
  const prepaidOrder = await services.getOrder(prepaid);
  const total = prepaidOrder.items.reduce((sum, item) => sum + item.unitPriceCents, 0);
  await services.recordPayment(driver, {
    orderId: prepaid,
    amountCents: total,
    method: 'zelle',
    idempotencyKey: crypto.randomUUID(),
  });

  const { tripId } = await startFor([prepaid, unpaid]);
  let trip = await services.getActiveTrip();
  const stopA = trip!.stops.find((stop) => stop.orders.some((e) => e.orderId.toString() === prepaid))!;
  const stopB = trip!.stops.find((stop) => stop.orders.some((e) => e.orderId.toString() === unpaid))!;

  // Already-paid order: completing must NOT create a second payment.
  const before = await services.listPaymentsForOrder(new services.ObjectId(prepaid));
  await services.completeStopOrder(driver, {
    tripId,
    stopId: stopA.stopId,
    orderId: prepaid,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const afterPayments = await services.listPaymentsForOrder(new services.ObjectId(prepaid));
  assert.equal(afterPayments.length, before.length, 'no duplicate payment for prepaid order');
  assert.equal((await services.getOrder(prepaid)).state, 'delivered');

  // Unpaid order: completing paid collects exactly the balance.
  trip = await services.getActiveTrip();
  await services.completeStopOrder(driver, {
    tripId,
    stopId: stopB.stopId,
    orderId: unpaid,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const unpaidPayments = await services.listPaymentsForOrder(new services.ObjectId(unpaid));
  assert.equal(unpaidPayments.length, 1);
  const unpaidOrder = await services.getOrder(unpaid);
  const unpaidTotal = unpaidOrder.items.reduce((sum, item) => sum + item.unitPriceCents, 0);
  assert.equal(unpaidPayments[0]!.cents, unpaidTotal, 'collects exactly the balance');

  // Trip resolved → returning state.
  trip = await services.getActiveTrip();
  assert.equal(trip!.status, 'returning');
  await endActiveTrip();
  await services.deleteOrders(driver, [prepaid, unpaid]);
});

test('delivered unpaid: no payment record, balance preserved, confirmable after trip end', async () => {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id, LOC_A);
  const { tripId } = await startFor([id]);
  const trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;
  await services.completeStopOrder(driver, {
    tripId,
    stopId: stop.stopId,
    orderId: id,
    outcome: 'delivered_unpaid',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  assert.equal((await services.getOrder(id)).state, 'delivered');
  assert.equal((await services.listPaymentsForOrder(new services.ObjectId(id))).length, 0, 'no payment created');

  const entry = (await services.getActiveTrip())!.stops[0]!.orders[0]!;
  assert.equal(entry.status, 'delivered');
  assert.equal(entry.outcome, 'delivered_unpaid');

  await endActiveTrip();

  // Payment confirmation AFTER the trip has ended — the normal payment flow.
  const order = await services.getOrder(id);
  const total = order.items.reduce((sum, item) => sum + item.unitPriceCents, 0);
  await services.recordPayment(driver, {
    orderId: id,
    amountCents: total,
    method: 'zelle',
    idempotencyKey: crypto.randomUUID(),
  });
  const payments = await services.listPaymentsForOrder(new services.ObjectId(id));
  assert.equal(payments.length, 1);
  assert.equal(payments[0]!.method, 'zelle');
  await services.deleteOrders(driver, [id]);
});

test('idempotency: repeated completion never duplicates payment or delivery', async () => {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id, LOC_A);
  const { tripId } = await startFor([id]);
  const trip = await services.getActiveTrip();
  const key = crypto.randomUUID();
  const stopId = trip!.stops[0]!.stopId;

  const first = await services.completeStopOrder(driver, {
    tripId,
    stopId,
    orderId: id,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: key,
  });
  assert.equal(first.replayed, false);
  const second = await services.completeStopOrder(driver, {
    tripId,
    stopId,
    orderId: id,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: key,
  });
  assert.equal(second.replayed, true, 'same key replays harmlessly');
  assert.equal((await services.listPaymentsForOrder(new services.ObjectId(id))).length, 1, 'exactly one payment');
  await endActiveTrip();
  await services.deleteOrders(driver, [id]);
});

test('any-order processing: customers can be handled in any sequence at a stop', async () => {
  const ids: string[] = [];
  for (let index = 0; index < 3; index += 1) {
    const id = await services.createOrder(driver, orderInput());
    await makeReady(id, LOC_A);
    ids.push(id);
  }
  const { tripId } = await startFor(ids);
  let trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;
  assert.equal(stop.orders.length, 3);

  // Complete the LAST customer first — no sequence enforcement.
  const last = stop.orders[stop.orders.length - 1]!;
  await services.completeStopOrder(driver, {
    tripId,
    stopId: stop.stopId,
    orderId: last.orderId.toString(),
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  assert.equal((await services.getOrder(last.orderId.toString())).state, 'delivered');
  for (const other of stop.orders.slice(0, -1)) {
    assert.equal((await services.getOrder(other.orderId.toString())).state, 'assigned');
  }

  // Defer the first, complete the middle — stop fully resolved.
  trip = await services.getActiveTrip();
  await services.deferStopOrders(driver, {
    tripId,
    stopId: stop.stopId,
    orderIds: [stop.orders[0]!.orderId.toString()],
    expectedVersion: trip!.version,
  });
  trip = await services.getActiveTrip();
  await services.completeStopOrder(driver, {
    tripId,
    stopId: stop.stopId,
    orderId: stop.orders[1]!.orderId.toString(),
    outcome: 'delivered_unpaid',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  trip = await services.getActiveTrip();
  assert.equal(trip!.status, 'returning', 'stop resolves trip when all orders are non-pending');

  // The deferred order is back in the eligible queue.
  const deferredId = stop.orders[0]!.orderId.toString();
  const deferred = await services.getOrder(deferredId);
  assert.equal(deferred.state, 'open');
  assert.equal(deferred.tripId, undefined);
  assert.equal(deferred.deliveryReturn, undefined, 'deferral never triggers kitchen review');
  assert.equal(deferred.fulfilledAt, undefined, 'deferred is NOT delivered');

  // History: the old trip still records the deferral.
  const historyEntry = trip!.stops[0]!.orders.find((e) => e.orderId.toString() === deferredId)!;
  assert.equal(historyEntry.status, 'deferred');

  await endActiveTrip();

  // The deferred order can join a brand-new trip.
  const { tripId: trip2 } = await startFor([deferredId]);
  const trip2doc = await services.getActiveTrip();
  assert.equal(trip2doc!._id.toString(), trip2);
  assert.equal((await services.getOrder(deferredId)).state, 'assigned');
  await endActiveTrip();
  await services.deleteOrders(driver, ids);
});

test('bulk defer: all remaining orders at a stop release together', async () => {
  const ids: string[] = [];
  for (let index = 0; index < 3; index += 1) {
    const id = await services.createOrder(driver, orderInput());
    await makeReady(id, LOC_A);
    ids.push(id);
  }
  const { tripId } = await startFor([...ids]);
  const trip = await services.getActiveTrip();
  const stop = trip!.stops[0]!;
  await services.deferStopOrders(driver, {
    tripId,
    stopId: stop.stopId,
    orderIds: ids,
    expectedVersion: trip!.version,
  });
  const after = await services.getActiveTrip();
  assert.equal(after!.status, 'returning', 'fully deferred stop completes the trip');
  for (const id of ids) {
    const order = await services.getOrder(id);
    assert.equal(order.state, 'open');
    assert.equal(order.fulfilledAt, undefined, 'never silently marked delivered');
  }
  await endActiveTrip();
  await services.deleteOrders(driver, ids);
});

test('concurrency: stale version is rejected', async () => {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id, LOC_A);
  const { tripId } = await startFor([id]);
  const trip = await services.getActiveTrip();
  const stopId = trip!.stops[0]!.stopId;
  await assert.rejects(
    services.completeStopOrder(driver, {
      tripId,
      stopId,
      orderId: id,
      outcome: 'delivered_paid',
      paymentMethod: 'cash',
      expectedVersion: trip!.version + 5,
      idempotencyKey: crypto.randomUUID(),
    }),
    /concurrently/,
  );
  assert.equal((await services.getOrder(id)).state, 'assigned', 'nothing changed');
  await endActiveTrip();
  await services.deleteOrders(driver, [id]);
});

test('paid completion requires a method when a balance remains', async () => {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id, LOC_A);
  const { tripId } = await startFor([id]);
  const trip = await services.getActiveTrip();
  await assert.rejects(
    services.completeStopOrder(driver, {
      tripId,
      stopId: trip!.stops[0]!.stopId,
      orderId: id,
      outcome: 'delivered_paid',
      expectedVersion: trip!.version,
      idempotencyKey: crypto.randomUUID(),
    }),
    /hình thức thanh toán/,
  );
  await endActiveTrip();
  await services.deleteOrders(driver, [id]);
});

test('cancel trip: undelivered orders released, delivered work preserved', async () => {
  const a = await services.createOrder(driver, orderInput());
  const b = await services.createOrder(driver, orderInput());
  await makeReady(a, LOC_A);
  await makeReady(b, LOC_B);
  const { tripId } = await startFor([a, b]);
  let trip = await services.getActiveTrip();
  const stopA = trip!.stops.find((stop) => stop.orders.some((e) => e.orderId.toString() === a))!;
  await services.completeStopOrder(driver, {
    tripId,
    stopId: stopA.stopId,
    orderId: a,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  trip = await services.getActiveTrip();
  await services.cancelTrip(driver, {
    tripId,
    expectedVersion: trip!.version,
    reason: 'xe hư giữa đường',
  });
  assert.equal((await services.getOrder(a)).state, 'delivered', 'completed work preserved');
  assert.equal((await services.listPaymentsForOrder(new services.ObjectId(a))).length, 1, 'payment preserved');
  const released = await services.getOrder(b);
  assert.equal(released.state, 'open');
  assert.equal(released.tripId, undefined);
  assert.equal(await services.getActiveTrip(), null);
  await services.deleteOrders(driver, [a, b]);
});

test('returned orders need kitchen review; deferral does not', async () => {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id, LOC_A);
  const { tripId } = await startFor([id]);
  const trip = await services.getActiveTrip();
  await services.returnStopOrder(driver, {
    tripId,
    stopId: trip!.stops[0]!.stopId,
    orderId: id,
    expectedVersion: trip!.version,
    reason: 'khách không có nhà',
    exceptionType: 'customer_unavailable',
  });
  const returned = await services.getOrder(id);
  assert.equal(returned.state, 'open');
  assert.ok(returned.deliveryReturn, 'return flags kitchen review');
  await assert.rejects(planFor([id]), /not eligible/, 'not eligible until released');
  await services.releaseReturnedOrder(driver, id);
  const released = await services.getOrder(id);
  assert.equal(released.deliveryReturn, undefined);
  await endActiveTrip();
  await services.deleteOrders(driver, [id]);
});

test('reorder stops: reordering is stop-level, groups stay contiguous', async () => {
  const a1 = await services.createOrder(driver, orderInput());
  const a2 = await services.createOrder(driver, orderInput());
  const b1 = await services.createOrder(driver, orderInput());
  await makeReady(a1, LOC_A);
  await makeReady(a2, LOC_A);
  await makeReady(b1, LOC_B);
  const { tripId } = await startFor([a1, a2, b1]);
  const trip = await services.getActiveTrip();
  assert.equal(trip!.stops.length, 2);
  const reversed = [...trip!.stops].reverse().map((stop) => stop.stopId);
  await services.reorderStops(driver, {
    tripId,
    orderedStopIds: reversed,
    expectedVersion: trip!.version,
  });
  const reordered = await services.getActiveTrip();
  const sorted = [...reordered!.stops].sort((a, b) => a.sequence - b.sequence);
  assert.equal(sorted[0]!.stopId, reversed[0]);
  assert.equal(sorted[0]!.sequence, 0);
  assert.equal(sorted[1]!.sequence, 1);
  // The grouped stop keeps both orders together.
  const groupedStop = reordered!.stops.find((stop) => stop.orders.length === 2);
  assert.ok(groupedStop, 'group intact after reorder');
  await endActiveTrip();
  await services.deleteOrders(driver, [a1, a2, b1]);
});

test('trip payment listing covers payments recorded during the trip', async () => {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id, LOC_A);
  const { tripId } = await startFor([id]);
  const trip = await services.getActiveTrip();
  await services.completeStopOrder(driver, {
    tripId,
    stopId: trip!.stops[0]!.stopId,
    orderId: id,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const payments = await services.listTripPayments(tripId);
  assert.equal(payments.length, 1);
  await endActiveTrip();
  await services.deleteOrders(driver, [id]);
});


test('completion with tip: recorded atomically, method independent, never duplicated', async () => {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id, LOC_A);
  const { tripId } = await startFor([id]);
  const trip = await services.getActiveTrip();
  const stopId = trip!.stops[0]!.stopId;
  const key = crypto.randomUUID();

  // order payment in cash, tip in zelle — methods may differ
  await services.completeStopOrder(driver, {
    tripId,
    stopId,
    orderId: id,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    tipCents: 500,
    tipMethod: 'zelle',
    expectedVersion: trip!.version,
    idempotencyKey: key,
  });
  const payments = await services.listPaymentsForOrder(new services.ObjectId(id));
  const receipt = payments.find((p) => p.kind === 'receipt')!;
  const tip = payments.find((p) => p.kind === 'tip')!;
  assert.equal(receipt.method, 'cash');
  assert.equal(tip.method, 'zelle');
  assert.equal(tip.cents, 500);
  assert.equal(tip.tripId?.toString(), tripId, 'tip associated with the trip');

  // replay with the same key: no duplicate payment, no duplicate tip
  await services.completeStopOrder(driver, {
    tripId,
    stopId,
    orderId: id,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    tipCents: 500,
    tipMethod: 'zelle',
    expectedVersion: trip!.version,
    idempotencyKey: key,
  });
  const after = await services.listPaymentsForOrder(new services.ObjectId(id));
  assert.equal(after.filter((p) => p.kind === 'tip').length, 1, 'no duplicate tip');
  assert.equal(after.filter((p) => p.kind === 'receipt').length, 1, 'no duplicate payment');

  await endActiveTrip();
  await services.deleteOrders(driver, [id]);
});

test('completion defaults tip method to payment method; unpaid completion records no tip requirement', async () => {
  const id = await services.createOrder(driver, orderInput());
  await makeReady(id, LOC_A);
  const { tripId } = await startFor([id]);
  const trip = await services.getActiveTrip();
  await services.completeStopOrder(driver, {
    tripId,
    stopId: trip!.stops[0]!.stopId,
    orderId: id,
    outcome: 'delivered_paid',
    paymentMethod: 'zelle',
    tipCents: 200,
    expectedVersion: trip!.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const payments = await services.listPaymentsForOrder(new services.ObjectId(id));
  const tip = payments.find((p) => p.kind === 'tip')!;
  assert.equal(tip.method, 'zelle', 'tip method defaults to the order payment method');
  await endActiveTrip();
  await services.deleteOrders(driver, [id]);
});
