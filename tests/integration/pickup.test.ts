import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const staff = { device: 'counter-ipad' };

let replset: MongoMemoryReplSet;
let services: {
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  getOrder: typeof import('../../src/server/services/orders.ts').getOrder;
  recordPayment: typeof import('../../src/server/services/payments.ts').recordPayment;
  listPaymentsForOrder: typeof import('../../src/server/services/payments.ts').listPaymentsForOrder;
  setKitchenUnitState: typeof import('../../src/server/services/kitchen.ts').setKitchenUnitState;
  completePickupOrder: typeof import('../../src/server/services/pickup.ts').completePickupOrder;
  MongoClient: typeof import('mongodb').MongoClient;
  ObjectId: typeof import('mongodb').ObjectId;
};
let customerId = '';
const businessDate = '2026-12-24';

function pickupInput(overrides: Record<string, unknown> = {}) {
  return {
    customerId,
    creationIdempotencyKey: crypto.randomUUID(),
    businessDate,
    fulfillment: 'pickup' as const,
    deliveryInstructions: '',
    customerNotes: '',
    items: [
      {
        productSku: 'PARTY_TRAY' as const,
        quantity: 1,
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

async function makePickupOrder(packed = true, overrides: Record<string, unknown> = {}) {
  const orderId = await services.createOrder(staff, pickupInput(overrides));
  if (packed) {
    const order = await services.getOrder(orderId);
    for (const item of order.items) {
      await services.setKitchenUnitState(staff, orderId, item.itemId, 'packed');
    }
  }
  return services.getOrder(orderId);
}

function completionInput(order: { _id: unknown; version: number }, overrides: Record<string, unknown> = {}) {
  return {
    orderId: String(order._id),
    outcome: 'picked_up_paid' as const,
    paymentMethod: 'cash' as const,
    expectedVersion: order.version,
    idempotencyKey: crypto.randomUUID(),
    ...overrides,
  };
}

before(async () => {
  replset = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_pickup_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';
  process.env.ROUTING_PROVIDER = 'fake';

  const [schema, customers, orders, payments, kitchenSvc, pickup, mongodb] = await Promise.all([
    import('../../src/server/db/schema.ts'),
    import('../../src/server/services/customers.ts'),
    import('../../src/server/services/orders.ts'),
    import('../../src/server/services/payments.ts'),
    import('../../src/server/services/kitchen.ts'),
    import('../../src/server/services/pickup.ts'),
    import('mongodb'),
  ]);
  services = {
    migrateDatabase: schema.migrateDatabase,
    createCustomer: customers.createCustomer,
    createOrder: orders.createOrder,
    getOrder: orders.getOrder,
    recordPayment: payments.recordPayment,
    listPaymentsForOrder: payments.listPaymentsForOrder,
    setKitchenUnitState: kitchenSvc.setKitchenUnitState,
    completePickupOrder: pickup.completePickupOrder,
    MongoClient: mongodb.MongoClient,
    ObjectId: mongodb.ObjectId,
  };
  const migrateClient = new services.MongoClient(process.env.MONGODB_URI!);
  await migrateClient.connect();
  await services.migrateDatabase(migrateClient.db(process.env.MONGODB_DB));
  await migrateClient.close();
  customerId = await services.createCustomer(staff, {
    displayName: 'Pickup Customer',
    phone: '7135550200',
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

test('unpacked pickup orders cannot be completed', async () => {
  const order = await makePickupOrder(false);
  await assert.rejects(
    services.completePickupOrder(staff, completionInput(order)),
    /[Pp]ackaging/,
  );
  const after = await services.getOrder(String(order._id));
  assert.equal(after.state, 'open');
});

test('partially packed pickup orders cannot be completed', async () => {
  const orderId = await services.createOrder(
    staff,
    pickupInput({
      items: [
        { productSku: 'PARTY_TRAY', quantity: 1, proteinOption: 'regular', note: '', allergyFlag: false },
        { productSku: 'STANDARD', quantity: 1, proteinOption: 'regular', note: '', allergyFlag: false },
      ],
    }),
  );
  let order = await services.getOrder(orderId);
  await services.setKitchenUnitState(staff, orderId, order.items[0]!.itemId, 'packed');
  order = await services.getOrder(orderId);
  await assert.rejects(
    services.completePickupOrder(staff, completionInput(order)),
    /[Pp]ackaging/,
  );
});

test('packed pickup completes with cash payment, no address or trip required', async () => {
  const order = await makePickupOrder(true);
  assert.equal(order.locationSnapshot, undefined);
  const result = await services.completePickupOrder(staff, completionInput(order));
  assert.equal(result.replayed, false);

  const after = await services.getOrder(String(order._id));
  assert.equal(after.state, 'picked_up');
  assert.ok(after.fulfilledAt instanceof Date);
  assert.equal(after.tripId, undefined);

  const payments = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  const receipts = payments.filter((p) => p.kind === 'receipt');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]!.method, 'cash');
  assert.equal(receipts[0]!.cents > 0, true);
});

test('zelle payment records the zelle method', async () => {
  const order = await makePickupOrder(true);
  await services.completePickupOrder(
    staff,
    completionInput(order, { paymentMethod: 'zelle' }),
  );
  const payments = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  assert.equal(payments.find((p) => p.kind === 'receipt')?.method, 'zelle');
});

test('prepaid pickup completion creates no duplicate payment', async () => {
  const order = await makePickupOrder(true);
  // Pay the full balance up front through the normal ledger.
  const total = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  assert.equal(total.length, 0);
  // order total comes from the party tray price — read from the order itself
  const fresh = await services.getOrder(String(order._id));
  const balanceDue = fresh.items.reduce((sum, item) => sum + item.unitPriceCents * (item.quantity ?? 1), 0) + fresh.feeCents - fresh.discountCents;
  await services.recordPayment(staff, {
    orderId: String(order._id),
    amountCents: balanceDue,
    method: 'zelle',
    idempotencyKey: crypto.randomUUID(),
  });
  const before = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  const beforeReceipts = before.filter((p) => p.kind === 'receipt').length;

  const reloaded = await services.getOrder(String(order._id));
  await services.completePickupOrder(staff, completionInput(reloaded));

  const after = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  assert.equal(after.filter((p) => p.kind === 'receipt').length, beforeReceipts);
  const done = await services.getOrder(String(order._id));
  assert.equal(done.state, 'picked_up');
});

test('unpaid completion preserves the outstanding balance', async () => {
  const order = await makePickupOrder(true);
  await services.completePickupOrder(
    staff,
    completionInput(order, { outcome: 'picked_up_unpaid', paymentMethod: undefined }),
  );
  const after = await services.getOrder(String(order._id));
  assert.equal(after.state, 'picked_up');
  const payments = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  assert.equal(payments.filter((p) => p.kind === 'receipt').length, 0);
});

test('optional tip is recorded with the completion, independent method', async () => {
  const order = await makePickupOrder(true);
  await services.completePickupOrder(
    staff,
    completionInput(order, { tipCents: 500, tipMethod: 'zelle' }),
  );
  const payments = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  const tip = payments.find((p) => p.kind === 'tip');
  assert.ok(tip);
  assert.equal(tip.cents, 500);
  assert.equal(tip.method, 'zelle');
});

test('idempotent replay of the same completion key never duplicates', async () => {
  const order = await makePickupOrder(true);
  const input = completionInput(order, { tipCents: 300 });
  await services.completePickupOrder(staff, input);
  const replay = await services.completePickupOrder(staff, input);
  assert.equal(replay.replayed, true);

  const payments = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  assert.equal(payments.filter((p) => p.kind === 'receipt').length, 1);
  assert.equal(payments.filter((p) => p.kind === 'tip').length, 1);
});

test('concurrent completion with a different key is rejected, no duplicates', async () => {
  const order = await makePickupOrder(true);
  await services.completePickupOrder(staff, completionInput(order));
  // A second device attempting completion with its own key must conflict.
  await assert.rejects(
    services.completePickupOrder(staff, completionInput(order)),
    /already fulfilled|concurrent|changed/i,
  );
  const payments = await services.listPaymentsForOrder(new services.ObjectId(String(order._id)));
  assert.equal(payments.filter((p) => p.kind === 'receipt').length, 1);
});

test('stale version is rejected', async () => {
  const order = await makePickupOrder(true);
  await assert.rejects(
    services.completePickupOrder(staff, completionInput(order, { expectedVersion: order.version + 5 })),
    /changed|concurrent/i,
  );
  const after = await services.getOrder(String(order._id));
  assert.equal(after.state, 'open');
});

test('delivery orders cannot be completed through the pickup path', async () => {
  const orderId = await services.createOrder(
    staff,
    pickupInput({
      fulfillment: 'delivery',
      locationText: '1000 Test Street, Houston, TX 77000',
    }),
  );
  let order = await services.getOrder(orderId);
  for (const item of order.items) {
    await services.setKitchenUnitState(staff, orderId, item.itemId, 'packed');
  }
  order = await services.getOrder(orderId);
  await assert.rejects(
    services.completePickupOrder(staff, completionInput(order)),
    /pickup/i,
  );
});
