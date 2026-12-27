import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const actor = { device: 'customer-deletion-tests' };
let replset: MongoMemoryReplSet;
let services: {
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  getCustomer: typeof import('../../src/server/services/customers.ts').getCustomer;
  listCustomers: typeof import('../../src/server/services/customers.ts').listCustomers;
  deleteCustomer: typeof import('../../src/server/services/customers.ts').deleteCustomer;
  restoreCustomer: typeof import('../../src/server/services/customers.ts').restoreCustomer;
  permanentDeleteCustomer: typeof import('../../src/server/services/customers.ts').permanentDeleteCustomer;
  listDeletedCustomers: typeof import('../../src/server/services/customers.ts').listDeletedCustomers;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  listCustomerOrders: typeof import('../../src/server/services/orders.ts').listCustomerOrders;
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  MongoClient: typeof import('mongodb').MongoClient;
};

let customerId = '';
const businessDate = '2026-12-24';

function orderInput() {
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
  };
}

function customerInput(displayName: string) {
  return { displayName, phone: '7135550100', savedAddresses: [] };
}

before(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_customer_deletion_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';

  const [customers, orders, schema, mongodb] = await Promise.all([
    import('../../src/server/services/customers.ts'),
    import('../../src/server/services/orders.ts'),
    import('../../src/server/db/schema.ts'),
    import('mongodb'),
  ]);
  services = {
    createCustomer: customers.createCustomer,
    getCustomer: customers.getCustomer,
    listCustomers: customers.listCustomers,
    deleteCustomer: customers.deleteCustomer,
    restoreCustomer: customers.restoreCustomer,
    permanentDeleteCustomer: customers.permanentDeleteCustomer,
    listDeletedCustomers: customers.listDeletedCustomers,
    createOrder: orders.createOrder,
    listCustomerOrders: orders.listCustomerOrders,
    migrateDatabase: schema.migrateDatabase,
    MongoClient: mongodb.MongoClient,
  };

  const client = new services.MongoClient(process.env.MONGODB_URI);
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

test('deleted customer disappears from list and search but orders survive', async () => {
  customerId = await services.createCustomer(actor, customerInput('Deletion Test Customer'));
  const orderId = await services.createOrder(actor, orderInput());

  // Visible before deletion
  const before = await services.listCustomers('Deletion Test');
  assert.equal(before.length, 1);

  await services.deleteCustomer(actor, customerId);

  // Hidden from list and search afterwards
  assert.equal((await services.listCustomers('Deletion Test')).length, 0);
  assert.equal(
    (await services.listCustomers()).some((c) => c._id.toString() === customerId),
    false,
  );

  // Appears in the trash
  const trash = await services.listDeletedCustomers();
  assert.equal(
    trash.some((c) => c._id.toString() === customerId),
    true,
  );

  // Order history is unaffected — orders snapshot customer data
  const orders = await services.listCustomerOrders(customerId);
  assert.equal(
    orders.some((order) => order._id.toString() === orderId),
    true,
  );
});

test('new orders cannot be created for a deleted customer', async () => {
  await assert.rejects(() => services.createOrder(actor, orderInput()), /Customer not found/);
});

test('delete and restore are idempotent', async () => {
  const first = await services.deleteCustomer(actor, customerId);
  assert.equal(first.deleted, false); // already deleted — no-op

  const restored = await services.restoreCustomer(actor, customerId);
  assert.equal(restored.restored, true);
  const again = await services.restoreCustomer(actor, customerId);
  assert.equal(again.restored, false); // already restored — no-op

  // Visible again, order creation works again
  assert.equal((await services.listCustomers('Deletion Test')).length, 1);
  await services.createOrder(actor, orderInput());
});

test('permanent delete requires the trash, then destroys the record', async () => {
  const otherId = await services.createCustomer(actor, customerInput('Permanent Test Customer'));

  // Not in trash — must be rejected
  await assert.rejects(
    () => services.permanentDeleteCustomer(actor, otherId),
    /already in the trash/,
  );

  await services.deleteCustomer(actor, otherId);
  await services.permanentDeleteCustomer(actor, otherId);

  await assert.rejects(() => services.getCustomer(otherId), /Customer not found/);
  assert.equal(
    (await services.listDeletedCustomers()).some((c) => c._id.toString() === otherId),
    false,
  );
});
