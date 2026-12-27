import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const deviceA = { device: 'kitchen-ipad' };
const deviceB = { device: 'driver-phone' };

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
  recordTip: typeof import('../../src/server/services/payments.ts').recordTip;
  correctTip: typeof import('../../src/server/services/payments.ts').correctTip;
  listPaymentsForOrder: typeof import('../../src/server/services/payments.ts').listPaymentsForOrder;
  dailyReport: typeof import('../../src/server/services/reports.ts').dailyReport;
  setKitchenUnitState: typeof import('../../src/server/services/kitchen.ts').setKitchenUnitState;
  assertNotRateLimited: typeof import('../../src/server/rate-limit.ts').assertNotRateLimited;
  recordFailedAttempt: typeof import('../../src/server/rate-limit.ts').recordFailedAttempt;
  resetAttempts: typeof import('../../src/server/rate-limit.ts').resetAttempts;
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
    locationText: '1000 Test Street, Houston, TX 77000',
    unit: '',
    deliveryInstructions: 'Leave at door',
    customerNotes: 'Test order',
    items: [
      {
        productSku: 'PARTY_TRAY' as const,
        proteinOption: 'no_shrimp' as const,
        note: 'NO SHRIMP',
        allergyFlag: true,
      },
      {
        productSku: 'STANDARD' as const,
        proteinOption: 'regular' as const,
        note: 'Regular',
        allergyFlag: false,
      },
    ],
    feeCents: 0,
    discountCents: 0,
  };
}

async function rowFor(id: string) {
  const rows = await services.listOrdersWithPayments(businessDate);
  const row = rows.find((candidate) => candidate.order._id.toString() === id);
  assert.ok(row, 'order row exists');
  return row;
}

before(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_integration_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';

  const [schema, customers, orders, payments, kitchen, rateLimit, reports, mongodb] = await Promise.all([
    import('../../src/server/db/schema.ts'),
    import('../../src/server/services/customers.ts'),
    import('../../src/server/services/orders.ts'),
    import('../../src/server/services/payments.ts'),
    import('../../src/server/services/kitchen.ts'),
    import('../../src/server/rate-limit.ts'),
    import('../../src/server/services/reports.ts'),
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
    recordTip: payments.recordTip,
    correctTip: payments.correctTip,
    listPaymentsForOrder: payments.listPaymentsForOrder,
    dailyReport: reports.dailyReport,
    setKitchenUnitState: kitchen.setKitchenUnitState,
    assertNotRateLimited: rateLimit.assertNotRateLimited,
    recordFailedAttempt: rateLimit.recordFailedAttempt,
    resetAttempts: rateLimit.resetAttempts,
    MongoClient: mongodb.MongoClient,
  };

  const client = new services.MongoClient(process.env.MONGODB_URI);
  await client.connect();
  await services.migrateDatabase(client.db(process.env.MONGODB_DB!));
  await services.migrateDatabase(client.db(process.env.MONGODB_DB!));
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
  customerId = await services.createCustomer(deviceA, {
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

  orderId = await services.createOrder(deviceA, {
    ...orderInput('create-order-key-1'),
    deposit: {
      amountCents: 2500,
      method: 'zelle',
      receivedAt: '2026-12-24T15:00:00.000Z',
      idempotencyKey: 'deposit-key-1',
      note: 'Deposit',
    },
  });

  const row = await rowFor(orderId);
  assert.equal(row.totalCents, 7500);
  assert.equal(row.paidCents, 2500);
  assert.equal(row.balanceCents, 5000);
  assert.match(row.order.orderNumber, /^BC-20261224-0001$/);

  await services.updateCustomer(deviceA, customerId, {
    displayName: 'Renamed Customer',
    phone: '(713) 555-0199',
    savedAddresses: [],
    expectedVersion: 1,
  });
  const unchangedOrder = await services.getOrder(orderId);
  assert.equal(unchangedOrder.customerSnapshot.displayName, 'Integration Customer');
  assert.equal(unchangedOrder.customerSnapshot.phoneE164, '+17135550100');
});

test('order creation idempotency key replays without creating duplicate orders', async () => {
  const first = await services.createOrder(deviceA, orderInput('duplicate-create-key'));
  const second = await services.createOrder(deviceA, orderInput('duplicate-create-key'));
  assert.equal(first, second);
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
    services.recordPayment(deviceA, input),
    services.recordPayment(deviceB, input),
  ]);
  assert.equal(results.filter((result) => !result.replayed).length, 1);
  const row = await rowFor(orderId);
  assert.equal(
    row.payments.filter((payment) => payment.idempotencyKey === 'parallel-payment-key-1').length,
    1,
  );
  assert.equal(row.paidCents, 3500);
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
    services.recordPayment(deviceA, makeInput('a')),
    services.recordPayment(deviceB, makeInput('b')),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
  const row = await rowFor(orderId);
  assert.equal(row.paidCents, 7000);
  assert.equal(row.balanceCents, 500);
});

test('overpayment is rejected', async () => {
  await assert.rejects(
    services.recordPayment(deviceA, {
      orderId,
      amountCents: 501,
      method: 'cash',
      receivedAt: '2026-12-24T17:30:00.000Z',
      idempotencyKey: 'overpayment-key',
    }),
    /exceed|outstanding/i,
  );
});

test('refunds require the original receipt and respect per-receipt refundable caps', async () => {
  const row = await rowFor(orderId);
  const deposit = row.payments.find((payment) => payment.idempotencyKey === 'deposit-key-1');
  assert.ok(deposit);

  await assert.rejects(
    services.recordRefund(deviceA, {
      orderId,
      amountCents: 100,
      method: 'cash',
      idempotencyKey: 'refund-no-reverses',
      reason: 'Missing reversesId',
    }),
    /invalid|required|reverses/i,
  );

  const refund = await services.recordRefund(deviceA, {
    orderId,
    amountCents: 1000,
    method: 'zelle',
    idempotencyKey: 'refund-key-1',
    reason: 'Customer cancellation adjustment',
    reversesId: deposit._id.toString(),
  });
  assert.equal(refund.payment.method, 'zelle');
  assert.equal(refund.payment.reversesId?.toString(), deposit._id.toString());

  // Deposit was 2500, already refunded 1000 — 2000 more exceeds the per-receipt
  // refundable amount even though net collected across the order is higher.
  await assert.rejects(
    services.recordRefund(deviceA, {
      orderId,
      amountCents: 2000,
      method: 'cash',
      idempotencyKey: 'refund-key-exceeds-receipt',
      reason: 'Too much against one receipt',
      reversesId: deposit._id.toString(),
    }),
    /refundable amount/i,
  );

  const after = await rowFor(orderId);
  assert.equal(after.paidCents, 6000);
  assert.equal(after.balanceCents, 1500);
});

test('concurrent duplicate refund submissions produce one refund event', async () => {
  const row = await rowFor(orderId);
  const receipt = row.payments.find(
    (payment) => payment.kind === 'receipt' && payment.idempotencyKey.startsWith('race-payment-'),
  );
  assert.ok(receipt);
  const input = {
    orderId,
    amountCents: 500,
    method: 'cash' as const,
    idempotencyKey: 'duplicate-refund-key',
    reason: 'Accidental double tap',
    reversesId: receipt._id.toString(),
  };
  const results = await Promise.all([
    services.recordRefund(deviceA, input),
    services.recordRefund(deviceB, input),
  ]);
  assert.equal(results.filter((result) => !result.replayed).length, 1);
  const after = await rowFor(orderId);
  assert.equal(
    after.payments.filter((payment) => payment.idempotencyKey === 'duplicate-refund-key').length,
    1,
  );
  assert.equal(after.paidCents, 5500);
});

test('two devices updating different portions of the same order both succeed', async () => {
  const order = await services.getOrder(orderId);
  const [first, second] = order.items;
  await Promise.all([
    services.setKitchenUnitState(deviceA, orderId, first.itemId, 'prepared'),
    services.setKitchenUnitState(deviceB, orderId, second.itemId, 'packed'),
  ]);
  const after = await services.getOrder(orderId);
  assert.equal(after.items.find((item) => item.itemId === first.itemId)?.kitchenState, 'prepared');
  assert.equal(after.items.find((item) => item.itemId === second.itemId)?.kitchenState, 'packed');
});

test('two devices updating the same portion converge without error', async () => {
  const order = await services.getOrder(orderId);
  const target = order.items[0];
  const results = await Promise.allSettled([
    services.setKitchenUnitState(deviceA, orderId, target.itemId, 'packed'),
    services.setKitchenUnitState(deviceB, orderId, target.itemId, 'packed'),
  ]);
  const failures = results.filter((result) => result.status === 'rejected');
  assert.equal(failures.length, 0);
  const after = await services.getOrder(orderId);
  assert.equal(after.items[0].kitchenState, 'packed');
  assert.ok(after.items[0].preparedAt, 'prepared timestamp backfilled when jumping to packed');
});

test('stale order edit fails after kitchen progress bumps the version', async () => {
  const order = await services.getOrder(orderId);
  const staleVersion = order.version;
  await services.setKitchenUnitState(deviceA, orderId, order.items[1].itemId, 'prepared');
  const edit = {
    ...orderInput(),
    expectedVersion: staleVersion,
    items: order.items.map((item) => ({
      itemId: item.itemId,
      productSku: item.productSku,
      proteinOption: item.proteinOption,
      note: item.note,
      allergyFlag: item.allergyFlag,
    })),
  };
  await assert.rejects(services.updateOrder(deviceA, orderId, edit), /changed by someone else/i);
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
    services.updateOrder(deviceA, orderId, edit),
    services.updateOrder(deviceB, orderId, edit),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);

  const updated = await services.getOrder(orderId);
  await assert.rejects(
    services.updateOrder(deviceA, orderId, {
      ...edit,
      expectedVersion: updated.version,
      discountCents: 2500,
    }),
    /refund first/i,
  );
});

test('passcode rate limiting blocks after repeated failures and resets', async () => {
  const key = 'integration-rate-limit-key';
  await services.resetAttempts(key);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await services.assertNotRateLimited(key);
    await services.recordFailedAttempt(key);
  }
  await assert.rejects(services.assertNotRateLimited(key), /too many/i);
  await services.resetAttempts(key);
  await services.assertNotRateLimited(key);
});


// ---------------------------------------------------------------------------
// Tips and payment-method standardization
// ---------------------------------------------------------------------------

async function orderWithBalance() {
  const id = await services.createOrder(deviceA, {
    customerId,
    creationIdempotencyKey: crypto.randomUUID(),
    businessDate,
    fulfillment: 'pickup' as const,
    locationText: '',
    unit: '',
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
  });
  return id;
}

test('tips: record independently, never reduce the order balance', async () => {
  const id = await orderWithBalance();
  const { ObjectId } = await import('mongodb');
  const before = await rowFor(id);
  const balanceBefore = before.balanceCents;

  await services.recordTip(deviceA, {
    orderId: id,
    amountCents: 500,
    method: 'zelle',
    idempotencyKey: crypto.randomUUID(),
  });
  const after = await rowFor(id);
  assert.equal(after.balanceCents, balanceBefore, 'tip never reduces the outstanding balance');
  assert.equal(after.paidCents, before.paidCents, 'tip never counts as order payment');

  // order payment and tip may use different methods
  await services.recordPayment(deviceA, {
    orderId: id,
    amountCents: 100,
    method: 'cash',
    idempotencyKey: crypto.randomUUID(),
  });
  const payments = await services.listPaymentsForOrder(new ObjectId(id));
  const kinds = payments.map((p) => p.kind).sort();
  assert.deepEqual(kinds, ['receipt', 'tip']);
});

test('tips: duplicate submission is idempotent', async () => {
  const id = await orderWithBalance();
  const key = crypto.randomUUID();
  const input = { orderId: id, amountCents: 300, method: 'cash' as const, idempotencyKey: key };
  const first = await services.recordTip(deviceA, input);
  const second = await services.recordTip(deviceA, input);
  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  const { ObjectId } = await import('mongodb');
  const payments = await services.listPaymentsForOrder(new ObjectId(id));
  assert.equal(payments.filter((p) => p.kind === 'tip').length, 1, 'exactly one tip recorded');
});

test('tips: correction reverses exactly once and nets to zero', async () => {
  const id = await orderWithBalance();
  const { ObjectId } = await import('mongodb');
  const recorded = await services.recordTip(deviceA, {
    orderId: id,
    amountCents: 700,
    method: 'zelle',
    idempotencyKey: crypto.randomUUID(),
  });
  await services.correctTip(deviceA, {
    tipId: recorded.payment._id.toString(),
    reason: 'ghi nhầm số tiền',
    idempotencyKey: crypto.randomUUID(),
  });
  const payments = await services.listPaymentsForOrder(new ObjectId(id));
  const tipNet = payments.reduce(
    (sum, p) => sum + (p.kind === 'tip' ? p.cents : p.kind === 'tip_reversal' ? -p.cents : 0),
    0,
  );
  assert.equal(tipNet, 0, 'corrected tip nets to zero');

  // a second correction of the same tip is rejected
  await assert.rejects(
    services.correctTip(deviceA, {
      tipId: recorded.payment._id.toString(),
      reason: 'lần thứ hai',
      idempotencyKey: crypto.randomUUID(),
    }),
    /already been corrected/,
  );
});

test('methods: venmo and other are rejected for new transactions', async () => {
  const id = await orderWithBalance();
  await assert.rejects(
    services.recordPayment(deviceA, {
      orderId: id,
      amountCents: 100,
      method: 'venmo',
      idempotencyKey: crypto.randomUUID(),
    }),
    /invalid|Invalid/,
  );
  await assert.rejects(
    services.recordTip(deviceA, {
      orderId: id,
      amountCents: 100,
      method: 'other',
      idempotencyKey: crypto.randomUUID(),
    }),
    /invalid|Invalid/,
  );
  // zelle and cash still work
  await services.recordPayment(deviceA, {
    orderId: id,
    amountCents: 100,
    method: 'zelle',
    idempotencyKey: crypto.randomUUID(),
  });
});

test('reports: tips counted separately, total funds = receipts + tips', async () => {
  const id = await orderWithBalance();
  const { businessDate: toBusinessDate } = await import('../../src/domain/operations.ts');
  const reportDate = toBusinessDate(new Date().toISOString());
  const order = await services.getOrder(id);
  const total = order.items.reduce((sum, item) => sum + item.unitPriceCents, 0);
  const before = await services.dailyReport(reportDate);

  await services.recordPayment(deviceA, {
    orderId: id,
    amountCents: total,
    method: 'cash',
    idempotencyKey: crypto.randomUUID(),
  });
  await services.recordTip(deviceA, {
    orderId: id,
    amountCents: 450,
    method: 'zelle',
    idempotencyKey: crypto.randomUUID(),
  });
  await services.recordTip(deviceA, {
    orderId: id,
    amountCents: 150,
    method: 'cash',
    idempotencyKey: crypto.randomUUID(),
  });

  const report = await services.dailyReport(reportDate);
  assert.equal(
    report.totalReceiptsCents - before.totalReceiptsCents,
    total,
    'order payment counted as receipt only',
  );
  assert.equal(report.totalTipsCents - before.totalTipsCents, 600, 'tips counted separately');
  assert.equal(
    report.totalFundsCents,
    report.totalReceiptsCents + report.totalTipsCents,
    'total funds = order payments + tips, no double counting',
  );
  assert.equal(report.tipsByMethod.zelle - before.tipsByMethod.zelle, 450);
  assert.equal(report.tipsByMethod.cash - before.tipsByMethod.cash, 150);
  assert.equal(report.receiptsByMethod.cash - before.receiptsByMethod.cash, total);
});


// ---------------------------------------------------------------------------
// New menu: standard products, quantities, custom items
// ---------------------------------------------------------------------------

function menuOrderInput(items: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    customerId,
    creationIdempotencyKey: crypto.randomUUID(),
    businessDate,
    fulfillment: 'pickup' as const,
    locationText: '',
    unit: '',
    deliveryInstructions: '',
    customerNotes: '',
    items,
    feeCents: 0,
    discountCents: 0,
    ...overrides,
  };
}

test('menu: all four standard products price correctly with quantities', async () => {
  const id = await services.createOrder(deviceA, menuOrderInput([
    { productSku: 'STANDARD', quantity: 2, note: '', allergyFlag: false },
    { productSku: 'TOM_ONLY', quantity: 1, note: '', allergyFlag: false },
    { productSku: 'BO_ONLY', quantity: 3, note: '', allergyFlag: false },
    { productSku: 'PARTY_TRAY', quantity: 1, note: '', allergyFlag: false },
  ]));
  const order = await services.getOrder(id);
  const byName = new Map(order.items.map((item) => [item.productName, item]));
  assert.equal(byName.get('Standard')?.unitPriceCents, 1500);
  assert.equal(byName.get('Tôm Only')?.unitPriceCents, 2000);
  assert.equal(byName.get('Bò Only')?.unitPriceCents, 1800);
  assert.equal(byName.get('Party Tray')?.unitPriceCents, 6000);
  assert.equal(byName.get('BO_ONLY') ?? undefined, undefined);
  // total = 2*1500 + 2000 + 3*1800 + 6000 = 3000+2000+5400+6000 = 16400
  const row = await rowFor(id);
  assert.equal(row.totalCents, 16400, 'quantity-aware line totals');
  assert.equal(order.items.find((item) => item.productSku === 'BO_ONLY')?.quantity, 3);
});

test('menu: multiple custom items with names, prices, quantities', async () => {
  const id = await services.createOrder(deviceA, menuOrderInput([
    { productSku: 'STANDARD', quantity: 1, note: '', allergyFlag: false },
    { productSku: 'CUSTOM', quantity: 2, customName: 'Thêm chả', customPriceCents: 500, note: 'í­\t thôi'.trim(), allergyFlag: false },
    { productSku: 'CUSTOM', quantity: 1, customName: 'Nước sốt riêng', customPriceCents: 0, note: '', allergyFlag: true },
  ]));
  const order = await services.getOrder(id);
  const customs = order.items.filter((item) => item.productSku === 'CUSTOM');
  assert.equal(customs.length, 2);
  assert.equal(customs[0]?.productName, 'Thêm chả');
  // total = 1500 + 2*500 + 0 = 2500
  const row = await rowFor(id);
  assert.equal(row.totalCents, 2500);
  assert.ok(customs[1]?.allergyFlag, 'custom allergy flag preserved');
});

test('menu: custom items require name and price', async () => {
  await assert.rejects(
    services.createOrder(deviceA, menuOrderInput([
      { productSku: 'CUSTOM', quantity: 1, customPriceCents: 500, note: '', allergyFlag: false },
    ])),
    /name/,
  );
  await assert.rejects(
    services.createOrder(deviceA, menuOrderInput([
      { productSku: 'CUSTOM', quantity: 1, customName: 'X', note: '', allergyFlag: false },
    ])),
    /price/,
  );
});

test('menu: editing custom items — quantity, price, removal', async () => {
  const id = await services.createOrder(deviceA, menuOrderInput([
    { productSku: 'CUSTOM', quantity: 1, customName: 'Topping A', customPriceCents: 300, note: '', allergyFlag: false },
    { productSku: 'CUSTOM', quantity: 1, customName: 'Topping B', customPriceCents: 200, note: '', allergyFlag: false },
  ]));
  const order = await services.getOrder(id);
  const [keep] = order.items;
  // edit: change kept item qty+price, drop the other, add a standard line
  await services.updateOrder(deviceA, id, {
    ...menuOrderInput([
      { itemId: keep!.itemId, productSku: 'CUSTOM', quantity: 3, customName: 'Topping A', customPriceCents: 350, note: '', allergyFlag: false },
      { productSku: 'STANDARD', quantity: 1, note: '', allergyFlag: false },
    ]),
    expectedVersion: order.version,
  });
  const updated = await services.getOrder(id);
  assert.equal(updated.items.length, 2, 'dropped item removed');
  const kept = updated.items.find((item) => item.itemId === keep!.itemId);
  assert.equal(kept?.quantity, 3);
  assert.equal(kept?.unitPriceCents, 350);
  // total = 3*350 + 1500 = 2550
  const row = await rowFor(id);
  assert.equal(row.totalCents, 2550);
});

test('menu: legacy TRAY/INDIVIDUAL skus rejected for new lines', async () => {
  await assert.rejects(
    services.createOrder(deviceA, menuOrderInput([
      { productSku: 'TRAY', quantity: 1, note: '', allergyFlag: false },
    ])),
    /not active/,
  );
});

test('menu: order edit round-trips legacy lines without rewriting history', async () => {
  // simulate a legacy order by direct document manipulation: create with a
  // standard product then rewrite the line as a legacy snapshot in-place
  const id = await services.createOrder(deviceA, menuOrderInput([
    { productSku: 'STANDARD', quantity: 1, note: '', allergyFlag: false },
  ]));
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(process.env.MONGODB_URI!);
  await client.connect();
  const col = client.db(process.env.MONGODB_DB!).collection('orders');
  const order = await services.getOrder(id);
  const legacyItem = {
    ...order.items[0],
    productSku: 'TRAY',
    productName: 'Khay lớn',
    unitPriceCents: 6000,
    proteinOption: 'no_shrimp',
  };
  delete legacyItem.quantity;
  await col.updateOne({ _id: order._id }, { $set: { items: [legacyItem] } });
  await client.close();

  // editing notes must not rewrite the legacy snapshot or reject the inactive sku
  const reloaded = await services.getOrder(id);
  await services.updateOrder(deviceA, id, {
    ...menuOrderInput([
      { itemId: legacyItem.itemId, productSku: 'TRAY', quantity: 1, proteinOption: 'no_shrimp', note: 'legacy note', allergyFlag: false },
    ]),
    expectedVersion: reloaded.version,
  });
  const updated = await services.getOrder(id);
  assert.equal(updated.items[0]?.productName, 'Khay lớn', 'legacy name preserved');
  assert.equal(updated.items[0]?.unitPriceCents, 6000, 'legacy price preserved');
});

test('menu: price changes never alter historical order totals', async () => {
  const id = await services.createOrder(deviceA, menuOrderInput([
    { productSku: 'STANDARD', quantity: 2, note: '', allergyFlag: false },
  ]));
  const before = await rowFor(id);
  assert.equal(before.totalCents, 3000);

  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(process.env.MONGODB_URI!);
  await client.connect();
  await client.db(process.env.MONGODB_DB!).collection('products').updateOne(
    { sku: 'STANDARD' },
    { $set: { defaultPriceCents: 1700 } },
  );
  await client.close();

  const after = await rowFor(id);
  assert.equal(after.totalCents, 3000, 'historical order immune to price change');

  // new orders use the new price
  const id2 = await services.createOrder(deviceA, menuOrderInput([
    { productSku: 'STANDARD', quantity: 1, note: '', allergyFlag: false },
  ]));
  const row2 = await rowFor(id2);
  assert.equal(row2.totalCents, 1700, 'new orders snapshot the new price');

  // restore catalog price for other tests
  const client2 = new MongoClient(process.env.MONGODB_URI!);
  await client2.connect();
  await client2.db(process.env.MONGODB_DB!).collection('products').updateOne(
    { sku: 'STANDARD' },
    { $set: { defaultPriceCents: 1500 } },
  );
  await client2.close();
});

test('menu: reports product breakdown includes custom items and quantities', async () => {
  const { businessDate: todayBiz } = await import('../../src/domain/operations.ts');
  const reportDate = todayBiz(new Date().toISOString());
  const before = await services.dailyReport(reportDate);
  const beforeStandard = before.productBreakdown.find((entry) => entry.name === 'Standard')?.quantity ?? 0;

  const id = await services.createOrder(deviceA, menuOrderInput(
    [
      { productSku: 'STANDARD', quantity: 2, note: '', allergyFlag: false },
      { productSku: 'CUSTOM', quantity: 1, customName: 'Bánh thêm', customPriceCents: 800, note: '', allergyFlag: false },
    ],
    { businessDate: reportDate },
  ));
  assert.ok(id);
  const report = await services.dailyReport(reportDate);
  const standard = report.productBreakdown.find((entry) => entry.name === 'Standard');
  assert.equal((standard?.quantity ?? 0) - beforeStandard, 2, 'quantity aggregated');
  const custom = report.productBreakdown.find((entry) => entry.name === 'Bánh thêm');
  assert.ok(custom, 'custom item appears under its own name');
  assert.equal(custom?.salesCents, 800);
});
