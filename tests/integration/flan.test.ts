import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { fulfillmentLineLabel, summarizeItemLines } from '../../src/lib/menu.ts';

const staff = { device: 'counter-ipad' };
const driver = { device: 'driver-phone' };

let replset: MongoMemoryReplSet;
let services: {
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  updateOrder: typeof import('../../src/server/services/orders.ts').updateOrder;
  getOrder: typeof import('../../src/server/services/orders.ts').getOrder;
  getDb: typeof import('../../src/server/db/mongo.ts').getDb;
  resolveOrderLocation: typeof import('../../src/server/services/orders.ts').resolveOrderLocation;
  orderTotalCents: typeof import('../../src/server/services/payments.ts').orderTotalCents;
  recordPayment: typeof import('../../src/server/services/payments.ts').recordPayment;
  listPaymentsForOrder: typeof import('../../src/server/services/payments.ts').listPaymentsForOrder;
  setKitchenUnitState: typeof import('../../src/server/services/kitchen.ts').setKitchenUnitState;
  completePickupOrder: typeof import('../../src/server/services/pickup.ts').completePickupOrder;
  dailyReport: typeof import('../../src/server/services/reports.ts').dailyReport;
  listActiveProducts: typeof import('../../src/server/services/products.ts').listActiveProducts;
  updateProductPrice: typeof import('../../src/server/services/products.ts').updateProductPrice;
  setDeliveryOrigin: typeof import('../../src/server/services/settings.ts').setDeliveryOrigin;
  planTrip: typeof import('../../src/server/services/trips.ts').planTrip;
  startTrip: typeof import('../../src/server/services/trips.ts').startTrip;
  getActiveTrip: typeof import('../../src/server/services/trips.ts').getActiveTrip;
  completeStopOrder: typeof import('../../src/server/services/trips.ts').completeStopOrder;
  endTrip: typeof import('../../src/server/services/trips.ts').endTrip;
  MongoClient: typeof import('mongodb').MongoClient;
  ObjectId: typeof import('mongodb').ObjectId;
};
let customerId = '';
const businessDate = '2026-12-24';

function flanItem(quantity: number, extra: Record<string, unknown> = {}) {
  return {
    productSku: 'FLAN' as const,
    quantity,
    note: '',
    allergyFlag: false,
    ...extra,
  };
}

function orderInput(items: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    customerId,
    creationIdempotencyKey: crypto.randomUUID(),
    businessDate,
    fulfillment: 'pickup' as const,
    deliveryInstructions: '',
    customerNotes: '',
    items,
    feeCents: 0,
    discountCents: 0,
    ...overrides,
  };
}

async function packOrder(orderId: string) {
  const order = await services.getOrder(orderId);
  for (const item of order.items) {
    await services.setKitchenUnitState(staff, orderId, item.itemId, 'packed');
  }
  return services.getOrder(orderId);
}

before(async () => {
  replset = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_flan_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';
  process.env.ROUTING_PROVIDER = 'fake';

  const [schema, customers, orders, payments, kitchen, pickup, reports, products, settings, trips, mongo, mongodb] =
    await Promise.all([
      import('../../src/server/db/schema.ts'),
      import('../../src/server/services/customers.ts'),
      import('../../src/server/services/orders.ts'),
      import('../../src/server/services/payments.ts'),
      import('../../src/server/services/kitchen.ts'),
      import('../../src/server/services/pickup.ts'),
      import('../../src/server/services/reports.ts'),
      import('../../src/server/services/products.ts'),
      import('../../src/server/services/settings.ts'),
      import('../../src/server/services/trips.ts'),
      import('../../src/server/db/mongo.ts'),
      import('mongodb'),
    ]);
  services = {
    migrateDatabase: schema.migrateDatabase,
    createCustomer: customers.createCustomer,
    createOrder: orders.createOrder,
    updateOrder: orders.updateOrder,
    getOrder: orders.getOrder,
    getDb: mongo.getDb,
    resolveOrderLocation: orders.resolveOrderLocation,
    orderTotalCents: payments.orderTotalCents,
    recordPayment: payments.recordPayment,
    listPaymentsForOrder: payments.listPaymentsForOrder,
    setKitchenUnitState: kitchen.setKitchenUnitState,
    completePickupOrder: pickup.completePickupOrder,
    dailyReport: reports.dailyReport,
    listActiveProducts: products.listActiveProducts,
    updateProductPrice: products.updateProductPrice,
    setDeliveryOrigin: settings.setDeliveryOrigin,
    planTrip: trips.planTrip,
    startTrip: trips.startTrip,
    getActiveTrip: trips.getActiveTrip,
    completeStopOrder: trips.completeStopOrder,
    endTrip: trips.endTrip,
    MongoClient: mongodb.MongoClient,
    ObjectId: mongodb.ObjectId,
  };
  const migrateClient = new services.MongoClient(process.env.MONGODB_URI!);
  await migrateClient.connect();
  await services.migrateDatabase(migrateClient.db(process.env.MONGODB_DB));
  await services.migrateDatabase(migrateClient.db(process.env.MONGODB_DB));
  await migrateClient.close();

  customerId = await services.createCustomer(staff, {
    displayName: 'Flan Test Customer',
    phone: '7135550333',
    savedAddresses: [],
  });
  await services.setDeliveryOrigin(driver, {
    text: 'https://www.google.com/maps/place/Origin/@29.7,-95.4,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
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

test('migration seeds Bánh flan as an active 250-cent catalog product', async () => {
  const products = await services.listActiveProducts();
  const flan = products.find((product) => product.sku === 'FLAN');
  assert.ok(flan);
  assert.equal(flan.name, 'Bánh flan');
  assert.equal(flan.defaultPriceCents, 250);
  assert.equal(flan.unitLabel, 'cái');
  assert.equal(flan.active, true);
});

test('server calculates price and promotion for quantities 1, 9, 10, 11, 19, 20, and 30', async () => {
  const cases = [
    { paid: 1, free: 0, fulfilled: 1, cents: 250 },
    { paid: 9, free: 0, fulfilled: 9, cents: 2250 },
    { paid: 10, free: 2, fulfilled: 12, cents: 2500 },
    { paid: 11, free: 2, fulfilled: 13, cents: 2750 },
    { paid: 19, free: 2, fulfilled: 21, cents: 4750 },
    { paid: 20, free: 4, fulfilled: 24, cents: 5000 },
    { paid: 30, free: 6, fulfilled: 36, cents: 7500 },
  ] as const;

  for (const expected of cases) {
    const orderId = await services.createOrder(staff, orderInput([flanItem(expected.paid)]));
    const order = await services.getOrder(orderId);
    assert.equal(order.items.length, 1);
    const item = order.items[0]!;
    assert.equal(item.productName, 'Bánh flan');
    assert.equal(item.unitPriceCents, 250);
    assert.equal(item.unitLabel, 'cái');
    assert.equal(item.quantity, expected.paid, `paid quantity ${expected.paid}`);
    assert.equal(item.promotionFreeQuantity, expected.free, `free quantity for ${expected.paid}`);
    assert.equal(item.fulfillmentQuantity, expected.fulfilled, `fulfillment for ${expected.paid}`);
    assert.equal(services.orderTotalCents(order), expected.cents, `revenue for ${expected.paid}`);
  }
});

test('multiple flan lines pool paid quantities and produce one correct packaging summary', async () => {
  const orderId = await services.createOrder(
    staff,
    orderInput([
      flanItem(6, { note: 'line one' }),
      flanItem(4, { note: 'line two' }),
    ]),
  );
  const order = await services.getOrder(orderId);
  const flans = order.items.filter((item) => item.productSku === 'FLAN');
  assert.equal(flans.length, 2);
  assert.equal(flans.reduce((sum, item) => sum + (item.quantity ?? 0), 0), 10);
  assert.equal(flans.reduce((sum, item) => sum + (item.promotionFreeQuantity ?? 0), 0), 2);
  assert.equal(flans.reduce((sum, item) => sum + (item.fulfillmentQuantity ?? 0), 0), 12);
  assert.equal(services.orderTotalCents(order), 2500);

  const [summary] = summarizeItemLines(order.items);
  assert.equal(summary?.name, 'Bánh flan');
  assert.equal(summary?.quantity, 12);
  assert.equal(summary?.paidQuantity, 10);
  assert.equal(summary?.freeQuantity, 2);
  assert.equal(fulfillmentLineLabel(summary!), 'Bánh flan: 12 cái (10 mua + 2 tặng)');
});

test('editing flan quantity recalculates promotion and resets changed kitchen work', async () => {
  const orderId = await services.createOrder(staff, orderInput([flanItem(9)]));
  let order = await packOrder(orderId);
  assert.equal(order.items[0]?.kitchenState, 'packed');
  assert.equal(order.items[0]?.promotionFreeQuantity, 0);

  const editItems = (quantity: number) =>
    order.items.map((item) => ({
      itemId: item.itemId,
      productSku: item.productSku,
      quantity,
      note: item.note,
      allergyFlag: item.allergyFlag,
    }));

  await services.updateOrder(staff, orderId, {
    ...orderInput(editItems(10)),
    expectedVersion: order.version,
  });
  order = await services.getOrder(orderId);
  assert.equal(order.items[0]?.promotionFreeQuantity, 2);
  assert.equal(order.items[0]?.fulfillmentQuantity, 12);
  assert.equal(order.items[0]?.kitchenState, 'pending');
  assert.equal(services.orderTotalCents(order), 2500);

  await services.updateOrder(staff, orderId, {
    ...orderInput(editItems(20)),
    expectedVersion: order.version,
  });
  order = await services.getOrder(orderId);
  assert.equal(order.items[0]?.promotionFreeQuantity, 4);
  assert.equal(order.items[0]?.fulfillmentQuantity, 24);
  assert.equal(services.orderTotalCents(order), 5000);
});

test('mixed orders charge paid flans only and reports distinguish paid/free/fulfilled', async () => {
  const reportDate = '2026-12-26';
  const orderId = await services.createOrder(
    staff,
    orderInput(
      [
        flanItem(10),
        { productSku: 'STANDARD', quantity: 1, note: '', allergyFlag: false },
      ],
      { businessDate: reportDate },
    ),
  );
  const order = await services.getOrder(orderId);
  assert.equal(services.orderTotalCents(order), 4000);

  await services.recordPayment(staff, {
    orderId,
    amountCents: 4000,
    method: 'cash',
    idempotencyKey: crypto.randomUUID(),
  });
  await assert.rejects(
    services.recordPayment(staff, {
      orderId,
      amountCents: 1,
      method: 'cash',
      idempotencyKey: crypto.randomUUID(),
    }),
    /exceed|outstanding/i,
    'free flans must not create additional balance',
  );

  const report = await services.dailyReport(reportDate);
  assert.equal(report.bookedCents, 4000);
  assert.equal(report.outstandingCents, 0);
  const flan = report.productBreakdown.find((entry) => entry.name === 'Bánh flan');
  assert.ok(flan);
  assert.equal(flan.paidQuantity, 10);
  assert.equal(flan.promotionalQuantity, 2);
  assert.equal(flan.fulfilledQuantity, 12);
  assert.equal(flan.salesCents, 2500);
  const standard = report.productBreakdown.find((entry) => entry.name === 'Standard');
  assert.equal(standard?.paidQuantity, 1);
  assert.equal(standard?.promotionalQuantity, 0);
  assert.equal(standard?.fulfilledQuantity, 1);
  assert.equal(standard?.salesCents, 1500);
});

test('flan-only pickup order packs and completes with the paid-only balance', async () => {
  const orderId = await services.createOrder(staff, orderInput([flanItem(10)]));
  const order = await packOrder(orderId);
  const result = await services.completePickupOrder(staff, {
    orderId,
    outcome: 'picked_up_paid',
    paymentMethod: 'cash',
    expectedVersion: order.version,
    idempotencyKey: crypto.randomUUID(),
  });
  assert.equal(result.replayed, false);
  const completed = await services.getOrder(orderId);
  assert.equal(completed.state, 'picked_up');
  assert.equal(completed.items[0]?.fulfillmentQuantity, 12);
  const payments = await services.listPaymentsForOrder(new services.ObjectId(orderId));
  assert.equal(payments.filter((payment) => payment.kind === 'receipt').length, 1);
  assert.equal(payments.find((payment) => payment.kind === 'receipt')?.cents, 2500);
});

test('flan-only delivery order plans, snapshots, completes, and ends a trip', async () => {
  const orderId = await services.createOrder(
    staff,
    orderInput([flanItem(10)], {
      fulfillment: 'delivery',
      locationText: '1000 Test Street, Houston, TX 77000',
    }),
  );
  let order = await services.getOrder(orderId);
  await services.resolveOrderLocation(driver, orderId, {
    text: 'https://www.google.com/maps/place/Stop/@29.76,-95.36,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
    confirmManual: true,
    saveAsLocationName: '',
    expectedVersion: order.version,
  });
  order = await packOrder(orderId);

  const proposal = await services.planTrip(driver, { businessDate, orderIds: [orderId] });
  const proposalOrder = proposal.stops[0]?.orders[0];
  assert.ok(proposalOrder);
  assert.equal(proposalOrder.unitCount, 12);
  assert.equal(proposalOrder.totalCents, 2500);
  const proposalFlan = proposalOrder.lines.find((line) => line.name === 'Bánh flan');
  assert.equal(proposalFlan?.quantity, 12);
  assert.equal(proposalFlan?.paidQuantity, 10);
  assert.equal(proposalFlan?.freeQuantity, 2);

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
  });
  let trip = await services.getActiveTrip();
  assert.ok(trip);
  assert.equal(trip._id.toString(), started.tripId);
  const stop = trip.stops[0]!;
  const stopOrder = stop.orders[0]!;
  assert.equal(stopOrder.itemsSummary.unitCount, 12);
  const tripFlan = stopOrder.itemsSummary.lines?.find((line) => line.name === 'Bánh flan');
  assert.equal(tripFlan?.quantity, 12);
  assert.equal(tripFlan?.freeQuantity, 2);

  await services.completeStopOrder(driver, {
    tripId: trip._id.toString(),
    stopId: stop.stopId,
    orderId,
    outcome: 'delivered_paid',
    paymentMethod: 'cash',
    expectedVersion: trip.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const delivered = await services.getOrder(orderId);
  assert.equal(delivered.state, 'delivered');
  const payments = await services.listPaymentsForOrder(new services.ObjectId(orderId));
  assert.equal(payments.find((payment) => payment.kind === 'receipt')?.cents, 2500);

  trip = await services.getActiveTrip();
  assert.ok(trip);
  await services.endTrip(driver, {
    tripId: trip._id.toString(),
    expectedVersion: trip.version,
  });
  assert.equal(await services.getActiveTrip(), null);
});

test('unchanged flan promotion snapshots survive unrelated order edits', async () => {
  const orderId = await services.createOrder(staff, orderInput([flanItem(10)]));
  const db = await services.getDb();
  // Simulate a snapshot written under an older promotion rule. The quantities
  // are intentionally inconsistent with the current rule so this test proves
  // that an unrelated edit does not recalculate immutable history.
  await db.collection('orders').updateOne(
    { _id: new services.ObjectId(orderId), 'items.productSku': 'FLAN' },
    {
      $set: {
        'items.$.promotionFreeQuantity': 5,
        'items.$.fulfillmentQuantity': 15,
      },
    },
  );

  const order = await services.getOrder(orderId);
  await services.updateOrder(staff, orderId, {
    ...orderInput(
      order.items.map((item) => ({
        itemId: item.itemId,
        productSku: item.productSku,
        quantity: item.quantity,
        note: item.note,
        allergyFlag: item.allergyFlag,
      })),
      { customerNotes: 'unrelated edit' },
    ),
    expectedVersion: order.version,
  });

  const updated = await services.getOrder(orderId);
  assert.equal(updated.customerNotes, 'unrelated edit');
  assert.equal(updated.items[0]?.promotionFreeQuantity, 5);
  assert.equal(updated.items[0]?.fulfillmentQuantity, 15);
  assert.equal(services.orderTotalCents(updated), 2500);
});

test('catalog price changes never rewrite historical flan order snapshots', async () => {
  const historicalId = await services.createOrder(staff, orderInput([flanItem(10)]));
  const before = await services.getOrder(historicalId);
  assert.equal(before.items[0]?.unitPriceCents, 250);
  assert.equal(services.orderTotalCents(before), 2500);

  await services.updateProductPrice(staff, 'FLAN', 300);
  try {
    const historical = await services.getOrder(historicalId);
    assert.equal(historical.items[0]?.unitPriceCents, 250);
    assert.equal(historical.items[0]?.promotionFreeQuantity, 2);
    assert.equal(historical.items[0]?.fulfillmentQuantity, 12);
    assert.equal(services.orderTotalCents(historical), 2500);

    const newOrderId = await services.createOrder(staff, orderInput([flanItem(1)]));
    const newOrder = await services.getOrder(newOrderId);
    assert.equal(newOrder.items[0]?.unitPriceCents, 300);
    assert.equal(services.orderTotalCents(newOrder), 300);
  } finally {
    await services.updateProductPrice(staff, 'FLAN', 250);
  }
});
