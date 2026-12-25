/**
 * Live MongoDB Atlas verification.
 *
 * - Reads credentials from .env.local (never prints them).
 * - Runs ALL write tests against an isolated scratch database that is
 *   dropped at the end. The operational database is only read (index
 *   verification) and never receives synthetic records.
 *
 * Usage: npm run verify:atlas
 */
import { readFileSync } from 'node:fs';

for (const file of ['.env.local', '.env']) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // missing file
  }
}

const OPERATIONAL_DB = process.env.MONGODB_DB;
if (!process.env.MONGODB_URI || !OPERATIONAL_DB) {
  console.error('MONGODB_URI or MONGODB_DB missing from environment.');
  process.exit(1);
}
const SCRATCH_DB = `${OPERATIONAL_DB}_verify_scratch`;

// Point every service at the scratch database BEFORE importing them.
process.env.MONGODB_DB = SCRATCH_DB;

let failures = 0;
function report(ok: boolean, label: string, detail = '') {
  console.log(`${ok ? '  ok:' : '  FAIL:'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures += 1;
}

async function main() {
  const [{ MongoClient }, schema, customers, orders, payments, kitchen, session, rateLimit] =
    await Promise.all([
      import('mongodb'),
      import('../src/server/db/schema.ts'),
      import('../src/server/services/customers.ts'),
      import('../src/server/services/orders.ts'),
      import('../src/server/services/payments.ts'),
      import('../src/server/services/kitchen.ts'),
      import('../src/server/session.ts'),
      import('../src/server/rate-limit.ts'),
    ]);

  const uri = process.env.MONGODB_URI as string;
  const probe = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });

  // --- Connectivity ---
  await probe.connect();
  const hello = await probe.db('admin').command({ hello: 1 });
  report(
    true,
    'connected to Atlas cluster',
    `topology: ${hello.setName ? 'replica set' : 'standalone'}, maxWireVersion ${hello.maxWireVersion}`,
  );
  report(!!hello.setName, 'cluster is a replica set (multi-document transactions supported)');

  // --- Operational DB: indexes only, read-only ---
  const opsDb = probe.db(OPERATIONAL_DB as string);
  const expected: Array<[string, string[]]> = [
    ['customers', ['phone']],
    ['orders', ['businessDate']],
    ['paymentEvents', ['orderId']],
  ];
  const opsCollections = (await opsDb.listCollections().toArray()).map((c) => c.name);
  for (const [coll, keyHints] of expected) {
    if (!opsCollections.includes(coll)) {
      report(false, `operational collection "${coll}" exists`, 'missing — did migration run?');
      continue;
    }
    const indexes = await opsDb.collection(coll).indexes();
    const missing = keyHints.filter(
      (hint) => !indexes.some((ix) => JSON.stringify(ix.key).includes(hint)),
    );
    report(
      missing.length === 0,
      `operational "${coll}" indexes present`,
      `${indexes.length} indexes${missing.length ? ', missing: ' + missing.join(',') : ''}`,
    );
  }
  const opsOrderCount = await opsDb.collection('orders').countDocuments();
  const opsCustomerCount = await opsDb.collection('customers').countDocuments();
  console.log(
    `  info: operational database currently holds ${opsCustomerCount} customers, ${opsOrderCount} orders (read-only, untouched)`,
  );

  // --- Scratch DB: full write verification ---
  const scratchClient = new MongoClient(uri);
  await scratchClient.connect();
  const scratchDb = scratchClient.db(SCRATCH_DB);
  await schema.migrateDatabase(scratchDb);
  await schema.migrateDatabase(scratchDb); // idempotency check
  report(true, 'scratch database migrated (twice, idempotent)', SCRATCH_DB);

  const device = { device: 'atlas-verification' };
  const businessDate = '2026-12-25';

  // Customer lifecycle
  const customerId = await customers.createCustomer(device, {
    displayName: 'Atlas Verify Customer',
    phone: '(713) 555-9999',
    savedAddresses: [
      {
        label: 'Home',
        line1: '1 Verification Way',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77000',
        notes: '',
      },
    ],
    notes: '',
  });
  report(!!customerId, 'customer created on Atlas');
  await customers.updateCustomer(device, customerId, {
    displayName: 'Atlas Verify Customer',
    phone: '(713) 555-9998',
    savedAddresses: [
      {
        label: 'Home',
        line1: '1 Verification Way',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77000',
        notes: '',
      },
    ],
    notes: 'updated',
    expectedVersion: 1,
  });
  report(true, 'customer updated on Atlas');

  // Order creation + idempotency
  const orderInput = {
    customerId,
    creationIdempotencyKey: crypto.randomUUID(),
    businessDate,
    fulfillment: 'delivery' as const,
    address: {
      label: 'Home',
      line1: '1 Verification Way',
      unit: '',
      city: 'Houston',
      state: 'TX',
      postalCode: '77000',
      notes: '',
    },
    deliveryInstructions: 'Verification delivery',
    customerNotes: '',
    items: [
      {
        productSku: 'TRAY' as const,
        proteinOption: 'no_shrimp' as const,
        note: 'No shrimp',
        allergyFlag: true,
      },
      {
        productSku: 'INDIVIDUAL' as const,
        proteinOption: 'regular' as const,
        note: '',
        allergyFlag: false,
      },
    ],
    feeCents: 0,
    discountCents: 0,
  };
  const orderId = await orders.createOrder(device, orderInput);
  report(!!orderId, 'order created on Atlas');
  const dupeId = await orders.createOrder(device, orderInput);
  report(dupeId === orderId, 'idempotent duplicate order creation returns same order');

  // Kitchen transitions — independent portions
  const created = await orders.getOrder(orderId);
  const [first, second] = created!.items;
  await kitchen.setKitchenUnitState(device, orderId, first.itemId, 'packed');
  await kitchen.setKitchenUnitState(device, orderId, second.itemId, 'prepared');
  const afterKitchen = await orders.getOrder(orderId);
  report(
    afterKitchen!.items[0].kitchenState === 'packed' &&
      afterKitchen!.items[1].kitchenState === 'prepared',
    'kitchen transitions persist independently on Atlas',
  );

  // Concurrent duplicate payment — exactly one real receipt (Atlas transactions)
  const dupPayment = {
    orderId,
    amountCents: 1000,
    method: 'cash' as const,
    receivedAt: new Date().toISOString(),
    idempotencyKey: `atlas-dup-${crypto.randomUUID()}`,
  };
  const dupResults = await Promise.all([
    payments.recordPayment(device, dupPayment),
    payments.recordPayment({ device: 'second-device' }, dupPayment),
  ]);
  report(
    dupResults.filter((r) => !r.replayed).length === 1,
    'concurrent duplicate payment: exactly one receipt written',
  );

  // Concurrent DISTINCT payments cannot overpay — real transaction conflict
  const orderTotal = created!.items.reduce((s, i) => s + i.unitPriceCents, 0);
  const remainingAfterDeposit = orderTotal - 1000;
  const makeRace = (suffix: string) => ({
    orderId,
    amountCents: remainingAfterDeposit, // each alone exactly pays the remaining balance
    method: 'zelle' as const,
    receivedAt: new Date().toISOString(),
    idempotencyKey: `atlas-race-${suffix}-${crypto.randomUUID()}`,
  });
  const raceResults = await Promise.allSettled([
    payments.recordPayment(device, makeRace('a')),
    payments.recordPayment({ device: 'second-device' }, makeRace('b')),
  ]);
  const raceOk = raceResults.filter((r) => r.status === 'fulfilled').length;
  const raceFail = raceResults.filter((r) => r.status === 'rejected').length;
  report(
    raceOk === 1 && raceFail === 1,
    'concurrent distinct payments cannot overpay (transaction isolation)',
    `${raceOk} accepted, ${raceFail} rejected`,
  );

  const row = (await orders.listOrdersWithPayments(businessDate)).find(
    (r) => r.order._id.toString() === orderId,
  );
  report(
    !!row && row.paidCents === orderTotal,
    'collected total correct after payments',
    `$${((row?.paidCents ?? 0) / 100).toFixed(2)} of $${(orderTotal / 100).toFixed(2)} total`,
  );

  // Overpayment rejected
  let overpayRejected = false;
  try {
    await payments.recordPayment(device, {
      orderId,
      amountCents: 1,
      method: 'cash',
      receivedAt: new Date().toISOString(),
      idempotencyKey: `atlas-overpay-${crypto.randomUUID()}`,
    });
  } catch {
    overpayRejected = true;
  }
  report(overpayRejected, 'overpayment beyond balance rejected');

  // Refund tied to the race receipt, then per-receipt cap enforcement
  const raceReceipt = row!.payments.find((p) => p.method === 'zelle');
  const refund = await payments.recordRefund(device, {
    orderId,
    amountCents: 500,
    method: 'zelle',
    idempotencyKey: `atlas-refund-${crypto.randomUUID()}`,
    reason: 'Verification refund',
    reversesId: raceReceipt!._id.toString(),
  });
  report(
    refund.payment.reversesId?.toString() === raceReceipt!._id.toString(),
    'refund recorded and tied to original receipt',
  );
  const rowAfterRefund = (await orders.listOrdersWithPayments(businessDate)).find(
    (r) => r.order._id.toString() === orderId,
  );
  report(
    rowAfterRefund!.paidCents === orderTotal - 500,
    'net collected correct after refund',
    `$${(rowAfterRefund!.paidCents / 100).toFixed(2)}`,
  );

  let capRejected = false;
  try {
    await payments.recordRefund(device, {
      orderId,
      amountCents: orderTotal, // exceeds what remains refundable on that receipt (receipt holds remainingAfterDeposit - 500)
      method: 'cash',
      idempotencyKey: `atlas-refund-cap-${crypto.randomUUID()}`,
      reason: 'Cap probe',
      reversesId: raceReceipt!._id.toString(),
    });
  } catch {
    capRejected = true;
  }
  report(capRejected, 'over-refund rejected at per-receipt cap');

  // Session tokens with the real SESSION_SECRET
  const secret = process.env.SESSION_SECRET as string;
  const token = session.createSessionToken('atlas-verify-device', secret);
  const verified = session.verifySessionToken(token, secret);
  report(
    !!verified && verified.device === 'atlas-verify-device',
    'session token sign/verify roundtrip with real secret',
  );
  report(
    !session.verifySessionToken(token.slice(0, -2) + 'xx', secret),
    'tampered session token rejected',
  );
  report(
    !session.verifySessionToken(token, 'wrong-secret'),
    'session token rejected under wrong secret',
  );

  // Rate limiting persisted in Mongo
  const ip = '203.0.113.99';
  for (let i = 0; i < 5; i += 1) await rateLimit.recordFailedAttempt(ip);
  let blocked = false;
  try {
    await rateLimit.assertNotRateLimited(ip);
  } catch {
    blocked = true;
  }
  report(blocked, 'rate-limit lockout persisted in Mongo after 5 failures');
  await rateLimit.resetAttempts(ip);
  let unlocked = true;
  try {
    await rateLimit.assertNotRateLimited(ip);
  } catch {
    unlocked = false;
  }
  report(unlocked, 'rate-limit reset clears lockout');

  // --- Cleanup: drop scratch database entirely ---
  await scratchDb.dropDatabase();
  const dbList = await probe.db('admin').command({ listDatabases: 1 });
  report(
    !dbList.databases.some((d: { name: string }) => d.name === SCRATCH_DB),
    'scratch database dropped — no test residue on cluster',
  );

  // Confirm operational DB untouched
  const opsOrderCountAfter = await opsDb.collection('orders').countDocuments();
  const opsCustomerCountAfter = await opsDb.collection('customers').countDocuments();
  report(
    opsOrderCountAfter === opsOrderCount && opsCustomerCountAfter === opsCustomerCount,
    'operational database untouched by verification',
    `${opsCustomerCountAfter} customers, ${opsOrderCountAfter} orders before and after`,
  );

  await scratchClient.close();
  await probe.close();
  if (globalThis.__banhCanMongoClientPromise) {
    const c = await globalThis.__banhCanMongoClientPromise;
    await c.close();
    globalThis.__banhCanMongoClientPromise = undefined;
  }

  console.log(
    failures === 0
      ? '\nATLAS VERIFICATION PASSED'
      : `\nATLAS VERIFICATION FAILED: ${failures} check(s)`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('Verification crashed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
