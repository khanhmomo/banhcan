import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const actor = {
  id: '000000000000000000000001',
  email: 'owner@example.com',
  displayName: 'Test Owner',
  roles: ['owner', 'operator', 'driver'] as Array<'owner' | 'operator' | 'driver'>,
};
const driverActor = {
  ...actor,
  id: '000000000000000000000002',
  roles: ['driver'] as Array<'driver'>,
};

let replset: MongoMemoryReplSet;
let services: {
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  updateCustomer: typeof import('../../src/server/services/customers.ts').updateCustomer;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  updateOrder: typeof import('../../src/server/services/orders.ts').updateOrder;
  getOrder: typeof import('../../src/server/services/orders.ts').getOrder;
  listOrdersWithPayments: typeof import('../../src/server/services/orders.ts').listOrdersWithPayments;
  recordPayment: typeof import('../../src/server/services/payments.ts').recordPayment;
  recordRefund: typeof import('../../src/server/services/payments.ts').recordRefund;
  MongoClient: typeof import('mongodb').MongoClient;
};
let customerId = '';
let orderId = '';
const businessDate = '2026-12-24';

function orderInput(creationIdempotencyKey = crypto.randomUUID()) {
  return {
    customerId,
    creationIdempotencyKey,
    businessDate,
    fulfillment: 'delivery' as const,
    address: {
      label: 'Home',
      line1: '1000 Test Street',
      unit: '',
      city: 'Houston',
      state: 'TX',
      postalCode: '77000',
      notes: 'Test gate notes',
    },
    deliveryInstructions: 'Leave at door',
    customerNotes: 'Test order',
    items: [
      {
        productSku: 'TRAY' as const,
        proteinOption: 'no_shrimp' as const,
        note: 'NO SHRIMP',
        allergyFlag: true,
      },
      {
        productSku: 'INDIVIDUAL' as const,
        proteinOption: 'regular' as const,
        note: 'Regular',
        allergyFlag: false,
      },
    ],
    feeCents: 0,
    discountCents: 0,
  };
}

before(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_integration_test';

  const [schema, customers, orders, payments, mongodb] = await Promise.all([
    import('../../src/server/db/schema.ts'),
    import('../../src/server/services/customers.ts'),
    import('../../src/server/services/orders.ts'),
    import('../../src/server/services/payments.ts'),
    import('mongodb'),
  ]);
  services = {
    migrateDatabase: schema.migrateDatabase,
    createCustomer: customers.createCustomer,
    updateCustomer: customers.updateCustomer,
    createOrder: orders.createOrder,
    updateOrder: orders.updateOrder,
    getOrder: orders.getOrder,
    listOrdersWithPayments: orders.listOrdersWithPayments,
    recordPayment: payments.recordPayment,
    recordRefund: payments.recordRefund,
    MongoClient: mongodb.MongoClient,
  };

  const client = new services.MongoClient(process.env.MONGODB_URI);
  await client.connect();
  await services.migrateDatabase(client.db(process.env.MONGODB_DB));
  await services.migrateDatabase(client.db(process.env.MONGODB_DB));
  await client.close();
});

after(async () => {
  if (globalThis.__banhCanMongoClientPromise) {
    const client = await globalThis.__banhCanMongoClientPromise;
    await client.close();
    globalThis.__banhCanMongoClientPromise = undefined;
  }
  await replset?.stop();
});

test('customer, order, deposit, and independent customer snapshot lifecycle', async () => {
  customerId = await services.createCustomer(actor, {
    displayName: 'Integration Customer',
    phone: '(713) 555-0100',
    savedAddresses: [
      {
        label: 'Home',
        line1: '1000 Test Street',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77000',
        notes: 'Original note',
      },
    ],
  });

  orderId = await services.createOrder(actor, {
    ...orderInput('create-order-key-1'),
    deposit: {
      amountCents: 2500,
      method: 'zelle',
      receivedAt: '2026-12-24T15:00:00.000Z',
      idempotencyKey: 'deposit-key-1',
      note: 'Deposit',
    },
  });

  const rows = await services.listOrdersWithPayments(businessDate);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].totalCents, 7500);
  assert.equal(rows[0].paidCents, 2500);
  assert.equal(rows[0].balanceCents, 5000);
  assert.equal(rows[0].order.items.length, 2);
  assert.equal(rows[0].order.items[0].allergyFlag, true);
  assert.match(rows[0].order.orderNumber, /^BC-20261224-0001$/);

  await services.updateCustomer(actor, customerId, {
    displayName: 'Renamed Customer',
    phone: '(713) 555-0199',
    savedAddresses: [],
    expectedVersion: 1,
  });
  const unchangedOrder = await services.getOrder(orderId);
  assert.equal(unchangedOrder.customerSnapshot.displayName, 'Integration Customer');
  assert.equal(unchangedOrder.customerSnapshot.phoneE164, '+17135550100');
  assert.equal(unchangedOrder.addressSnapshot?.line1, '1000 Test Street');
});

test('order creation idempotency key replays without creating duplicate orders', async () => {
  const first = await services.createOrder(actor, orderInput('duplicate-create-key'));
  const second = await services.createOrder(actor, orderInput('duplicate-create-key'));
  assert.equal(first, second);
  const rows = await services.listOrdersWithPayments(businessDate);
  assert.equal(rows.filter((row) => row.order._id.toString() === first).length, 1);
});

test('parallel duplicate payment submissions produce one receipt', async () => {
  const input = {
    orderId,
    amountCents: 1000,
    method: 'cash' as const,
    receivedAt: '2026-12-24T16:00:00.000Z',
    idempotencyKey: 'parallel-payment-key-1',
  };
  const results = await Promise.all([
    services.recordPayment(actor, input),
    services.recordPayment(actor, input),
  ]);
  assert.equal(results.filter((result) => !result.replayed).length, 1);
  const rows = await services.listOrdersWithPayments(businessDate);
  const row = rows.find((candidate) => candidate.order._id.toString() === orderId);
  assert.equal(
    row?.payments.filter((payment) => payment.idempotencyKey === 'parallel-payment-key-1').length,
    1,
  );
  assert.equal(row?.paidCents, 3500);
});

test('concurrent distinct payments cannot overpay the order', async () => {
  const makeInput = (suffix: string) => ({
    orderId,
    amountCents: 3500,
    method: 'cash' as const,
    receivedAt: '2026-12-24T17:00:00.000Z',
    idempotencyKey: `race-payment-${suffix}`,
  });
  const results = await Promise.allSettled([
    services.recordPayment(actor, makeInput('a')),
    services.recordPayment(actor, makeInput('b')),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
  const rows = await services.listOrdersWithPayments(businessDate);
  const row = rows.find((candidate) => candidate.order._id.toString() === orderId);
  assert.equal(row?.paidCents, 7000);
  assert.equal(row?.balanceCents, 500);
});

test('overpayment is rejected and refunds are owner-only with balance caps', async () => {
  await assert.rejects(
    services.recordPayment(actor, {
      orderId,
      amountCents: 501,
      method: 'cash',
      receivedAt: '2026-12-24T17:30:00.000Z',
      idempotencyKey: 'overpayment-key',
    }),
    /exceed|outstanding/i,
  );
  await assert.rejects(
    services.recordRefund(driverActor, {
      orderId,
      amountCents: 1000,
      method: 'cash',
      idempotencyKey: 'driver-refund-key',
      reason: 'Driver should not refund',
    }),
    /permission/i,
  );
  await services.recordRefund(actor, {
    orderId,
    amountCents: 1000,
    method: 'cash',
    idempotencyKey: 'refund-key-1',
    reason: 'Customer cancellation adjustment',
  });
  await assert.rejects(
    services.recordRefund(actor, {
      orderId,
      amountCents: 7000,
      method: 'cash',
      idempotencyKey: 'refund-key-too-large',
      reason: 'Too much',
    }),
    /cannot exceed/i,
  );
  const rows = await services.listOrdersWithPayments(businessDate);
  const row = rows.find((candidate) => candidate.order._id.toString() === orderId);
  assert.equal(row?.paidCents, 6000);
  assert.equal(row?.balanceCents, 1500);
});

test('concurrent order edits use optimistic concurrency and payment totals constrain edits', async () => {
  const order = await services.getOrder(orderId);
  const edit = {
    ...orderInput(),
    expectedVersion: order.version,
    items: order.items.map((item) => ({
      itemId: item.itemId,
      productSku: item.productSku,
      proteinOption: item.proteinOption,
      note: item.note,
      allergyFlag: item.allergyFlag,
    })),
  };
  const results = await Promise.allSettled([
    services.updateOrder(actor, orderId, edit),
    services.updateOrder(actor, orderId, edit),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);

  const updated = await services.getOrder(orderId);
  await assert.rejects(
    services.updateOrder(actor, orderId, {
      ...edit,
      expectedVersion: updated.version,
      discountCents: 2000,
    }),
    /refund first/i,
  );
});
