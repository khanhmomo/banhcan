import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const staff = { device: 'counter-ipad' };

let replset: MongoMemoryReplSet;
let services: {
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  listCustomers: typeof import('../../src/server/services/customers.ts').listCustomers;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  getOrder: typeof import('../../src/server/services/orders.ts').getOrder;
  MongoClient: typeof import('mongodb').MongoClient;
};

before(async () => {
  replset = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_phoneless_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';
  process.env.ROUTING_PROVIDER = 'fake';

  const [schema, customers, orders, mongodb] = await Promise.all([
    import('../../src/server/db/schema.ts'),
    import('../../src/server/services/customers.ts'),
    import('../../src/server/services/orders.ts'),
    import('mongodb'),
  ]);
  services = {
    migrateDatabase: schema.migrateDatabase,
    createCustomer: customers.createCustomer,
    listCustomers: customers.listCustomers,
    createOrder: orders.createOrder,
    getOrder: orders.getOrder,
    MongoClient: mongodb.MongoClient,
  };
  const client = new services.MongoClient(process.env.MONGODB_URI!);
  await client.connect();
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

test('customer creation without a phone number succeeds', async () => {
  const id = await services.createCustomer(staff, {
    displayName: 'Khách Không Phone',
    phone: '',
    savedAddresses: [],
  });
  assert.ok(id);
});

test('invalid phone is still rejected when a value is provided', async () => {
  await assert.rejects(
    services.createCustomer(staff, {
      displayName: 'Bad Phone',
      phone: '123',
      savedAddresses: [],
    }),
    /phone/i,
  );
});

test('valid phone still normalized when provided', async () => {
  await services.createCustomer(staff, {
    displayName: 'Has Phone',
    phone: '7135559999',
    savedAddresses: [],
  });
  const matches = await services.listCustomers('7135559999');
  assert.ok(matches.some((c) => c.displayName === 'Has Phone' && c.phoneE164 === '+17135559999'));
});

test('phoneless customer is searchable by name', async () => {
  await services.createCustomer(staff, {
    displayName: 'Cô Tư Không Số',
    phone: '',
    savedAddresses: [],
  });
  const matches = await services.listCustomers('co tu khong so');
  assert.ok(matches.length >= 1);
  // accent-insensitive
  const accented = await services.listCustomers('Cô Tư');
  assert.ok(accented.some((c) => c.displayName === 'Cô Tư Không Số'));
});

test('order creation succeeds for a phoneless customer', async () => {
  const customerId = await services.createCustomer(staff, {
    displayName: 'Pickup No Phone',
    phone: '',
    savedAddresses: [],
  });
  const orderId = await services.createOrder(staff, {
    customerId,
    creationIdempotencyKey: crypto.randomUUID(),
    businessDate: '2026-12-24',
    fulfillment: 'pickup',
    deliveryInstructions: '',
    customerNotes: '',
    items: [
      {
        productSku: 'STANDARD',
        quantity: 2,
        proteinOption: 'regular',
        note: '',
        allergyFlag: false,
      },
    ],
    feeCents: 0,
    discountCents: 0,
  });
  const order = await services.getOrder(orderId);
  assert.equal(order.customerSnapshot.phoneE164, '');
});

test('multiple phoneless customers never merge or conflict', async () => {
  const a = await services.createCustomer(staff, {
    displayName: 'Nguyen Van A',
    phone: '',
    savedAddresses: [],
  });
  const b = await services.createCustomer(staff, {
    displayName: 'Nguyen Van B',
    phone: '',
    savedAddresses: [],
  });
  assert.notEqual(a, b);
});
