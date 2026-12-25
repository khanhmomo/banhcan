import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const actor = { device: 'test-device' };

let replset: MongoMemoryReplSet;
let services: {
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  getOrder: typeof import('../../src/server/services/orders.ts').getOrder;
  updateOrder: typeof import('../../src/server/services/orders.ts').updateOrder;
  listOrdersWithPayments: typeof import('../../src/server/services/orders.ts').listOrdersWithPayments;
  listCustomerOrders: typeof import('../../src/server/services/orders.ts').listCustomerOrders;
  recordPayment: typeof import('../../src/server/services/payments.ts').recordPayment;
  setKitchenUnitState: typeof import('../../src/server/services/kitchen.ts').setKitchenUnitState;
  deleteOrders: typeof import('../../src/server/services/deletion.ts').deleteOrders;
  restoreOrders: typeof import('../../src/server/services/deletion.ts').restoreOrders;
  permanentDeleteOrders: typeof import('../../src/server/services/deletion.ts').permanentDeleteOrders;
  markOrdersTest: typeof import('../../src/server/services/deletion.ts').markOrdersTest;
  cleanupTestOrders: typeof import('../../src/server/services/deletion.ts').cleanupTestOrders;
  previewDeleteOrders: typeof import('../../src/server/services/deletion.ts').previewDeleteOrders;
  listDeletedOrders: typeof import('../../src/server/services/deletion.ts').listDeletedOrders;
  exportBackup: typeof import('../../src/server/services/deletion.ts').exportBackup;
  dailyReport: typeof import('../../src/server/services/reports.ts').dailyReport;
  receiptsTrend: typeof import('../../src/server/services/reports.ts').receiptsTrend;
  listOutstandingOrders: typeof import('../../src/server/services/reports.ts').listOutstandingOrders;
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

async function payFull(orderId: string, receivedAt?: string) {
  const order = await services.getOrder(orderId);
  const rows = await services.listOrdersWithPayments(order.businessDate);
  const row = rows.find((candidate) => candidate.order._id.toString() === orderId);
  const total = row?.totalCents ?? 0;
  const balance = row ? row.balanceCents : total;
  return services.recordPayment(actor, {
    orderId,
    amountCents: balance,
    method: 'cash',
    receivedAt,
    idempotencyKey: crypto.randomUUID(),
  });
}

before(async () => {
  replset = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_deletion_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';

  const [schema, customers, orders, payments, kitchen, deletion, reports, mongodb] =
    await Promise.all([
      import('../../src/server/db/schema.ts'),
      import('../../src/server/services/customers.ts'),
      import('../../src/server/services/orders.ts'),
      import('../../src/server/services/payments.ts'),
      import('../../src/server/services/kitchen.ts'),
      import('../../src/server/services/deletion.ts'),
      import('../../src/server/services/reports.ts'),
      import('mongodb'),
    ]);
  services = {
    migrateDatabase: schema.migrateDatabase,
    createCustomer: customers.createCustomer,
    createOrder: orders.createOrder,
    getOrder: orders.getOrder,
    updateOrder: orders.updateOrder,
    listOrdersWithPayments: orders.listOrdersWithPayments,
    listCustomerOrders: orders.listCustomerOrders,
    recordPayment: payments.recordPayment,
    setKitchenUnitState: kitchen.setKitchenUnitState,
    deleteOrders: deletion.deleteOrders,
    restoreOrders: deletion.restoreOrders,
    permanentDeleteOrders: deletion.permanentDeleteOrders,
    markOrdersTest: deletion.markOrdersTest,
    cleanupTestOrders: deletion.cleanupTestOrders,
    previewDeleteOrders: deletion.previewDeleteOrders,
    listDeletedOrders: deletion.listDeletedOrders,
    exportBackup: deletion.exportBackup,
    dailyReport: reports.dailyReport,
    receiptsTrend: reports.receiptsTrend,
    listOutstandingOrders: reports.listOutstandingOrders,
    MongoClient: mongodb.MongoClient,
    ObjectId: mongodb.ObjectId,
  };
  const migrateClient = new services.MongoClient(process.env.MONGODB_URI!);
  await migrateClient.connect();
  await services.migrateDatabase(migrateClient.db(process.env.MONGODB_DB));
  await migrateClient.close();
  customerId = await services.createCustomer(actor, {
    displayName: 'Test Customer',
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

test('soft delete removes order from operational lists but keeps records', async () => {
  const orderId = await services.createOrder(actor, orderInput());
  await payFull(orderId);

  const beforeRows = await services.listOrdersWithPayments(businessDate);
  assert.ok(beforeRows.some((row) => row.order._id.toString() === orderId));

  const result = await services.deleteOrders(actor, [orderId]);
  assert.equal(result.deletedCount, 1);

  const afterRows = await services.listOrdersWithPayments(businessDate);
  assert.ok(!afterRows.some((row) => row.order._id.toString() === orderId));

  // customer history excludes it
  const history = await services.listCustomerOrders(customerId);
  assert.ok(!history.some((order) => order._id.toString() === orderId));

  // the document itself is intact internally, marked deleted
  const order = await services.getOrder(orderId);
  assert.ok(order.deletedAt instanceof Date);
  assert.equal(order.deletedBy, actor.device);

  // payment events preserved
  const trash = await services.listDeletedOrders();
  const trashRow = trash.find((row) => row.order._id.toString() === orderId);
  assert.ok(trashRow, 'order appears in trash');
  assert.ok(trashRow!.netPaidCents > 0, 'trash row keeps payment amount');
});

test('deleted order excluded from reports including cross-date payments', async () => {
  const orderId = await services.createOrder(actor, orderInput({ businessDate: '2026-12-20' }));
  // payment recorded on a different date than the order date
  const rows = await services.listOrdersWithPayments('2026-12-20');
  const row = rows.find((candidate) => candidate.order._id.toString() === orderId);
  const cents = row!.totalCents;
  await services.recordPayment(actor, {
    orderId,
    amountCents: cents,
    method: 'zelle',
    receivedAt: new Date('2026-12-22T18:00:00Z').toISOString(),
    idempotencyKey: crypto.randomUUID(),
  });

  const reportBefore = await services.dailyReport('2026-12-22');
  const receiptsBefore = reportBefore.totalReceiptsCents;

  await services.deleteOrders(actor, [orderId]);

  // order-date report loses booked sales
  const orderDateReport = await services.dailyReport('2026-12-20');
  assert.equal(orderDateReport.bookedCents, 0, 'booked sales exclude deleted order');
  // payment-date report loses the receipt even though it is a different day
  const paymentDateReport = await services.dailyReport('2026-12-22');
  assert.equal(
    paymentDateReport.totalReceiptsCents,
    receiptsBefore - cents,
    'cross-date receipt excluded after deletion',
  );
  // trend agrees
  const trend = await services.receiptsTrend('2026-12-22', 7);
  const day = trend.find((entry) => entry.date === '2026-12-22');
  assert.equal(
    day!.cents,
    paymentDateReport.totalReceiptsCents - paymentDateReport.totalRefundsCents,
  );

  // restore brings everything back exactly
  await services.restoreOrders(actor, [orderId]);
  const restored = await services.dailyReport('2026-12-22');
  assert.equal(restored.totalReceiptsCents, receiptsBefore, 'restore recalculates reports');
  const restoredOrderDate = await services.dailyReport('2026-12-20');
  assert.equal(restoredOrderDate.bookedCents, cents);
});

test('restore does not duplicate payment events', async () => {
  const orderId = await services.createOrder(actor, orderInput());
  await payFull(orderId);
  await services.deleteOrders(actor, [orderId]);
  await services.restoreOrders(actor, [orderId]);
  const rows = await services.listOrdersWithPayments(businessDate);
  const row = rows.find((candidate) => candidate.order._id.toString() === orderId);
  assert.ok(row);
  assert.equal(row!.payments.filter((event) => event.kind === 'receipt').length, 1);
  assert.equal(row!.balanceCents, 0);
});

test('delete and restore are idempotent', async () => {
  const orderId = await services.createOrder(actor, orderInput());
  await services.deleteOrders(actor, [orderId]);
  const second = await services.deleteOrders(actor, [orderId]);
  assert.equal(second.deletedCount, 0, 're-delete is a no-op');
  await services.restoreOrders(actor, [orderId]);
  const secondRestore = await services.restoreOrders(actor, [orderId]);
  assert.equal(secondRestore.restoredCount, 0, 're-restore is a no-op');
  const order = await services.getOrder(orderId);
  assert.equal(order.deletedAt, undefined);
});

test('mutations on deleted orders are rejected', async () => {
  const orderId = await services.createOrder(actor, orderInput());
  await services.deleteOrders(actor, [orderId]);

  await assert.rejects(
    services.recordPayment(actor, {
      orderId,
      amountCents: 100,
      method: 'cash',
      idempotencyKey: crypto.randomUUID(),
    }),
    /deleted/,
  );
  const order = await services.getOrder(orderId);
  await assert.rejects(
    services.setKitchenUnitState(actor, orderId, order.items[0]!.itemId, 'prepared'),
    /deleted/,
  );
  await assert.rejects(
    services.updateOrder(actor, orderId, { ...orderInput(), expectedVersion: order.version }),
    /deleted/,
  );
  await services.restoreOrders(actor, [orderId]);
});

test('orders assigned to a trip cannot be deleted', async () => {
  const orderId = await services.createOrder(actor, orderInput());
  // force the order into an assigned state with a trip reference
  const client = new services.MongoClient(process.env.MONGODB_URI!);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB);
  await db
    .collection('orders')
    .updateOne(
      { _id: new services.ObjectId(orderId) },
      { $set: { state: 'assigned', tripId: new services.ObjectId() } },
    );
  await client.close();

  await assert.rejects(services.deleteOrders(actor, [orderId]), /trip/);
  const preview = await services.previewDeleteOrders([orderId]);
  assert.equal(preview.blockedCount, 1);
  assert.equal(preview.deletableCount, 0);

  // cleanup: unassign and delete
  const client2 = new services.MongoClient(process.env.MONGODB_URI!);
  await client2.connect();
  await client2
    .db(process.env.MONGODB_DB)
    .collection('orders')
    .updateOne(
      { _id: new services.ObjectId(orderId) },
      { $set: { state: 'open' }, $unset: { tripId: '' } },
    );
  await client2.close();
  await services.deleteOrders(actor, [orderId]);
  await services.restoreOrders(actor, [orderId]);
});

test('test orders excluded from reports by default, included on demand', async () => {
  const orderId = await services.createOrder(
    actor,
    orderInput({ businessDate: '2026-12-21', isTest: true }),
  );
  const rows = await services.listOrdersWithPayments('2026-12-21');
  const row = rows.find((candidate) => candidate.order._id.toString() === orderId);
  const cents = row!.totalCents;

  const defaultReport = await services.dailyReport('2026-12-21');
  assert.equal(defaultReport.bookedCents, 0, 'test order excluded by default');
  assert.equal(defaultReport.testCount, 1);

  const inclusive = await services.dailyReport('2026-12-21', { includeTest: true });
  assert.equal(inclusive.bookedCents, cents, 'includeTest surfaces the order');

  const outstandingDefault = await services.listOutstandingOrders();
  assert.ok(!outstandingDefault.some((entry) => entry.order._id.toString() === orderId));
  const outstandingInclusive = await services.listOutstandingOrders(50, { includeTest: true });
  assert.ok(outstandingInclusive.some((entry) => entry.order._id.toString() === orderId));

  // unmark returns it to real reports
  await services.markOrdersTest(actor, [orderId], false);
  const realReport = await services.dailyReport('2026-12-21');
  assert.equal(realReport.bookedCents, cents);
  // re-mark for cleanup test below
  await services.markOrdersTest(actor, [orderId], true);
});

test('existing records are never auto-classified as test', async () => {
  const orderId = await services.createOrder(actor, orderInput({ businessDate: '2026-12-21' }));
  const order = await services.getOrder(orderId);
  assert.equal(order.isTest, undefined, 'no automatic test classification');
  await services.deleteOrders(actor, [orderId]);
  await services.permanentDeleteOrders(actor, [orderId]);
});

test('cleanupTestOrders only touches explicitly marked test orders', async () => {
  const realId = await services.createOrder(actor, orderInput({ businessDate: '2026-12-21' }));
  const before = await services.listOrdersWithPayments('2026-12-21');
  const testIds = before
    .filter((row) => row.order.isTest && !row.order.deletedAt)
    .map((row) => row.order._id.toString());
  assert.ok(testIds.length > 0, 'a test order exists to clean');

  await services.cleanupTestOrders(actor);

  const after = await services.listOrdersWithPayments('2026-12-21');
  assert.ok(
    after.some((row) => row.order._id.toString() === realId),
    'real order survives cleanup',
  );
  assert.ok(
    !after.some((row) => testIds.includes(row.order._id.toString())),
    'test orders moved to trash',
  );

  // restore everything for a clean slate, then remove both
  await services.restoreOrders(actor, testIds);
  await services.deleteOrders(actor, [realId, ...testIds]);
});

test('permanent deletion removes the order but retains payment events', async () => {
  const orderId = await services.createOrder(actor, orderInput());
  await payFull(orderId);
  await services.deleteOrders(actor, [orderId]);

  // cannot permanently delete a non-trashed order
  const liveId = await services.createOrder(actor, orderInput());
  await assert.rejects(services.permanentDeleteOrders(actor, [liveId]), /trash/);
  await services.deleteOrders(actor, [liveId]);

  await services.permanentDeleteOrders(actor, [orderId]);
  await assert.rejects(services.getOrder(orderId), /not found/i);

  // payment events retained for accounting, but orphaned — never in reports
  const client = new services.MongoClient(process.env.MONGODB_URI!);
  await client.connect();
  const eventCount = await client
    .db(process.env.MONGODB_DB)
    .collection('paymentEvents')
    .countDocuments({ orderId: new services.ObjectId(orderId) });
  assert.ok(eventCount > 0, 'financial records retained internally');
  await client.close();

  await services.permanentDeleteOrders(actor, [liveId]);
});

test('export backup includes all collections', async () => {
  const backup = await services.exportBackup();
  assert.ok(Array.isArray(backup.collections.customers));
  assert.ok(Array.isArray(backup.collections.orders));
  assert.ok(Array.isArray(backup.collections.paymentEvents));
  assert.ok(Array.isArray(backup.collections.locations));
  assert.ok(backup.collections.paymentEvents.length > 0, 'financial history in backup');
});

test('deleting a paid order removes it from outstanding and product counts', async () => {
  const orderId = await services.createOrder(actor, orderInput({ businessDate: '2026-12-19' }));
  const reportBefore = await services.dailyReport('2026-12-19');
  assert.equal(reportBefore.portions.trays, 1);
  const outstandingBefore = await services.listOutstandingOrders();
  assert.ok(outstandingBefore.some((entry) => entry.order._id.toString() === orderId));

  await services.deleteOrders(actor, [orderId]);

  const reportAfter = await services.dailyReport('2026-12-19');
  assert.equal(reportAfter.portions.trays, 0, 'product counts recalculated');
  assert.equal(reportAfter.outstandingCents, 0, 'outstanding recalculated');
  const outstandingAfter = await services.listOutstandingOrders();
  assert.ok(!outstandingAfter.some((entry) => entry.order._id.toString() === orderId));

  await services.deleteOrders(actor, [orderId]); // no-op
  await services.permanentDeleteOrders(actor, [orderId]);
});
