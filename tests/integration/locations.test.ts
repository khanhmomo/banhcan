import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

const device = { device: 'location-tests' };
let replset: MongoMemoryReplSet;
let services: {
  createLocation: typeof import('../../src/server/services/locations.ts').createLocation;
  updateLocation: typeof import('../../src/server/services/locations.ts').updateLocation;
  archiveLocation: typeof import('../../src/server/services/locations.ts').archiveLocation;
  searchLocations: typeof import('../../src/server/services/locations.ts').searchLocations;
  resolveLocationText: typeof import('../../src/server/services/locations.ts').resolveLocationText;
  isRoutable: typeof import('../../src/server/services/locations.ts').isRoutable;
  createCustomer: typeof import('../../src/server/services/customers.ts').createCustomer;
  createOrder: typeof import('../../src/server/services/orders.ts').createOrder;
  getOrder: typeof import('../../src/server/services/orders.ts').getOrder;
  resolveOrderLocation: typeof import('../../src/server/services/orders.ts').resolveOrderLocation;
  adoptSavedLocation: typeof import('../../src/server/services/orders.ts').adoptSavedLocation;
  setKitchenUnitState: typeof import('../../src/server/services/kitchen.ts').setKitchenUnitState;
  migrateDatabase: typeof import('../../src/server/db/schema.ts').migrateDatabase;
  getDb: typeof import('../../src/server/db/mongo.ts').getDb;
  MongoClient: typeof import('mongodb').MongoClient;
};

let customerId = '';
const businessDate = '2026-12-24';

function orderInput(locationText: string, extra: Record<string, unknown> = {}) {
  return {
    customerId,
    creationIdempotencyKey: crypto.randomUUID(),
    businessDate,
    fulfillment: 'delivery' as const,
    locationText,
    deliveryInstructions: '',
    customerNotes: '',
    items: [
      {
        productSku: 'INDIVIDUAL' as const,
        proteinOption: 'regular' as const,
        note: '',
        allergyFlag: false,
      },
    ],
    feeCents: 0,
    discountCents: 0,
    ...extra,
  };
}

before(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.APP_TIME_ZONE = 'America/Chicago';
  process.env.MONGODB_URI = replset.getUri();
  process.env.MONGODB_DB = 'banhcan_locations_test';
  process.env.SESSION_SECRET = 'integration-test-secret-key-32chars!';
  process.env.ACCESS_PASSCODE = 'integration-passcode';

  const [locations, customers, orders, kitchen, schema, mongo, mongodb] = await Promise.all([
    import('../../src/server/services/locations.ts'),
    import('../../src/server/services/customers.ts'),
    import('../../src/server/services/orders.ts'),
    import('../../src/server/services/kitchen.ts'),
    import('../../src/server/db/schema.ts'),
    import('../../src/server/db/mongo.ts'),
    import('mongodb'),
  ]);
  services = {
    createLocation: locations.createLocation,
    updateLocation: locations.updateLocation,
    archiveLocation: locations.archiveLocation,
    searchLocations: locations.searchLocations,
    resolveLocationText: locations.resolveLocationText,
    isRoutable: locations.isRoutable,
    createCustomer: customers.createCustomer,
    createOrder: orders.createOrder,
    getOrder: orders.getOrder,
    resolveOrderLocation: orders.resolveOrderLocation,
    adoptSavedLocation: orders.adoptSavedLocation,
    setKitchenUnitState: kitchen.setKitchenUnitState,
    migrateDatabase: schema.migrateDatabase,
    getDb: mongo.getDb,
    MongoClient: mongodb.MongoClient,
  };

  const client = new services.MongoClient(process.env.MONGODB_URI);
  await client.connect();
  await services.migrateDatabase(client.db(process.env.MONGODB_DB));
  await client.close();

  customerId = await services.createCustomer(device, {
    displayName: 'Location Test Customer',
    phone: '(713) 555-0100',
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

test('full street address recognition — accepted but unverified until provider confirmation', async () => {
  const db = await services.getDb();
  const result = await services.resolveLocationText(db, '8200 Broadway St, Houston 77061');
  assert.equal(result.snapshot.resolution, 'street');
  assert.equal(result.snapshot.verified, false);
  assert.equal(services.isRoutable({ ...result.snapshot, unit: undefined } as never), false);
});

test('saved location exact match auto-links, including accent-insensitive aliases', async () => {
  const locationId = await services.createLocation(device, {
    displayName: 'Chợ Tân Bình',
    aliases: ['Cho Tan Binh', 'Chợ TB'],
    originalText: '8200 Broadway St, Houston 77061',
    formattedAddress: '8200 Broadway St, Houston, TX 77061, USA',
    verification: 'manual',
  });
  const db = await services.getDb();

  for (const variant of ['Chợ Tân Bình', 'cho tan binh', 'CHỢ TB', 'cho tb']) {
    const result = await services.resolveLocationText(db, variant);
    assert.equal(result.snapshot.resolution, 'saved', `variant "${variant}" should match`);
    assert.equal(result.snapshot.locationId?.toString(), locationId);
    assert.equal(result.snapshot.verified, true);
  }

  const orderId = await services.createOrder(device, orderInput('cho tan binh'));
  const order = await services.getOrder(orderId);
  assert.equal(order.locationSnapshot?.resolution, 'saved');
  assert.equal(order.locationSnapshot?.locationId?.toString(), locationId);
  assert.ok(services.isRoutable(order.locationSnapshot));
});

test('ambiguous/fuzzy matches surface as suggestions, never auto-applied', async () => {
  await services.createLocation(device, {
    displayName: 'Chợ Tân Bình Warehouse',
    aliases: [],
    originalText: '999 Warehouse Rd, Houston',
    verification: 'unverified',
  });
  const suggestions = await services.searchLocations('tan binh');
  assert.ok(suggestions.length >= 2, 'both Tân Bình locations suggested');
  assert.ok(
    suggestions.every((suggestion) => suggestion.matchKind !== 'exact' || suggestions.length === 1),
  );

  // "Tan Binh" alone is not an exact match for either → order stays unlinked.
  const db = await services.getDb();
  const result = await services.resolveLocationText(db, 'Tan Binh');
  assert.notEqual(result.snapshot.resolution, 'saved');
  assert.ok(result.suggestions.length >= 1, 'suggestions offered for confirmation');
});

test('duplicate alias across locations is rejected to prevent ambiguity', async () => {
  await assert.rejects(
    services.createLocation(device, {
      displayName: 'Different Place',
      aliases: ['Chợ TB'],
      originalText: 'somewhere',
      verification: 'unverified',
    }),
    /conflict|unambiguous/i,
  );
});

test('unresolved nickname order creation, kitchen flow, then manual resolution', async () => {
  const orderId = await services.createOrder(device, orderInput('Nhà của Kha'));
  let order = await services.getOrder(orderId);
  assert.equal(order.locationSnapshot?.resolution, 'unresolved');
  assert.equal(order.locationSnapshot?.text, 'Nhà của Kha');
  assert.equal(services.isRoutable(order.locationSnapshot), false);

  // Kitchen preparation is never blocked by location state.
  const item = order.items[0];
  await services.setKitchenUnitState(device, orderId, item.itemId, 'packed');
  order = await services.getOrder(orderId);
  assert.equal(order.items[0].kitchenState, 'packed');

  // Resolve later with a full Google Maps link carrying coordinates.
  await services.resolveOrderLocation(device, orderId, {
    text: 'https://www.google.com/maps/place/Nha+cua+Kha/@29.76,-95.36,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
    confirmManual: false,
    saveAsLocationName: 'Nhà của Kha',
    expectedVersion: order.version,
  });
  order = await services.getOrder(orderId);
  assert.equal(order.locationSnapshot?.resolution, 'saved');
  assert.equal(order.locationSnapshot?.lat, 29.76);
  assert.equal(order.locationSnapshot?.lng, -95.36);
  assert.equal(order.locationSnapshot?.placeId, 'ChIJd8BlQ2bQI4cRLm2VnKjVk3M');
  assert.equal(services.isRoutable(order.locationSnapshot), true);

  // The nickname is now in the Address Book and auto-links for future orders.
  const db = await services.getDb();
  const future = await services.resolveLocationText(db, 'nha cua kha');
  assert.equal(future.snapshot.resolution, 'saved');
});

test('shortened maps link needs manual confirmation before routing', async () => {
  const db = await services.getDb();
  const result = await services.resolveLocationText(db, 'https://maps.app.goo.gl/abc123');
  assert.equal(result.snapshot.resolution, 'link');
  assert.equal(result.snapshot.verified, false);
  assert.equal(services.isRoutable(result.snapshot as never), false);

  const orderId = await services.createOrder(device, orderInput('https://maps.app.goo.gl/abc123'));
  let order = await services.getOrder(orderId);
  assert.equal(services.isRoutable(order.locationSnapshot), false);

  await services.resolveOrderLocation(device, orderId, {
    text: '',
    confirmManual: true,
    saveAsLocationName: '',
    expectedVersion: order.version,
  });
  order = await services.getOrder(orderId);
  assert.equal(order.locationSnapshot?.verified, true);
});

test('bare nicknames cannot be manually confirmed without real address data', async () => {
  const orderId = await services.createOrder(device, orderInput('Chỗ quen thuộc'));
  const order = await services.getOrder(orderId);
  await assert.rejects(
    services.resolveOrderLocation(device, orderId, {
      text: '',
      confirmManual: true,
      saveAsLocationName: '',
      expectedVersion: order.version,
    }),
    /recognizable|Google Maps link|street address/i,
  );
});

test('historical snapshots are preserved when the Address Book entry changes', async () => {
  const locationId = await services.createLocation(device, {
    displayName: 'Snapshot Test Place',
    aliases: [],
    originalText: '100 Original St, Houston',
    formattedAddress: '100 Original St, Houston, TX',
    verification: 'manual',
  });
  const orderId = await services.createOrder(device, orderInput('Snapshot Test Place'));
  const before = await services.getOrder(orderId);
  assert.equal(before.locationSnapshot?.formattedAddress, '100 Original St, Houston, TX');

  const location = await services.searchLocations('Snapshot Test Place');
  const current = location[0];
  await services.updateLocation(device, locationId, {
    displayName: 'Snapshot Test Place',
    aliases: [],
    originalText: '100 Original St, Houston',
    formattedAddress: '555 Corrected Ave, Houston, TX',
    verification: 'manual',
    expectedVersion: 1,
  });
  void current;

  // Snapshot unchanged — no silent mutation.
  const after = await services.getOrder(orderId);
  assert.equal(after.locationSnapshot?.formattedAddress, '100 Original St, Houston, TX');

  // Explicit adoption brings in the corrected data.
  await services.adoptSavedLocation(device, orderId, { expectedVersion: after.version });
  const adopted = await services.getOrder(orderId);
  assert.equal(adopted.locationSnapshot?.formattedAddress, '555 Corrected Ave, Houston, TX');
});

test('archived locations no longer match but historical orders keep working', async () => {
  const locationId = await services.createLocation(device, {
    displayName: 'Archive Me Place',
    aliases: [],
    originalText: '1 Archive Ln',
    verification: 'manual',
  });
  const orderId = await services.createOrder(device, orderInput('Archive Me Place'));
  await services.archiveLocation(device, locationId);
  const db = await services.getDb();
  const result = await services.resolveLocationText(db, 'Archive Me Place');
  assert.notEqual(result.snapshot.resolution, 'saved');
  const order = await services.getOrder(orderId);
  assert.equal(order.locationSnapshot?.resolution, 'saved');
});

test('address book reuse across different customers', async () => {
  const otherCustomer = await services.createCustomer(device, {
    displayName: 'Second Customer',
    phone: '(713) 555-0111',
    savedAddresses: [],
  });
  const first = await services.createOrder(device, orderInput('Chợ Tân Bình'));
  const second = await services.createOrder(device, {
    ...orderInput('Chợ Tân Bình'),
    customerId: otherCustomer,
  });
  const firstOrder = await services.getOrder(first);
  const secondOrder = await services.getOrder(second);
  assert.equal(
    firstOrder.locationSnapshot?.locationId?.toString(),
    secondOrder.locationSnapshot?.locationId?.toString(),
  );
  assert.notEqual(firstOrder.customerId.toString(), secondOrder.customerId.toString());
});

test('non-google urls and invalid links fall back to unresolved without throwing', async () => {
  const db = await services.getDb();
  for (const text of ['https://evil.example.com/maps', 'https://www.google.com/search?q=x']) {
    const result = await services.resolveLocationText(db, text);
    assert.equal(result.snapshot.resolution, 'unresolved');
    assert.equal(result.snapshot.verified, false);
  }
});
