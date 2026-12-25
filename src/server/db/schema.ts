import type { Db } from 'mongodb';

type Validator = Record<string, unknown>;

const addressSchema = {
  bsonType: 'object',
  required: ['id', 'label', 'line1', 'city', 'state', 'postalCode'],
  additionalProperties: false,
  properties: {
    id: { bsonType: 'string' },
    label: { bsonType: 'string' },
    line1: { bsonType: 'string' },
    unit: { bsonType: 'string' },
    city: { bsonType: 'string' },
    state: { bsonType: 'string' },
    postalCode: { bsonType: 'string' },
    notes: { bsonType: 'string' },
  },
};

export const collectionValidators: Record<string, Validator> = {
  users: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['emailNormalized', 'displayName', 'roles', 'active', 'createdAt', 'updatedAt'],
      properties: {
        emailNormalized: { bsonType: 'string' },
        displayName: { bsonType: 'string' },
        roles: { bsonType: 'array', items: { enum: ['owner', 'operator', 'driver'] } },
        active: { bsonType: 'bool' },
        createdAt: { bsonType: 'date' },
        updatedAt: { bsonType: 'date' },
        lastSignInAt: { bsonType: 'date' },
      },
    },
  },
  customers: {
    $jsonSchema: {
      bsonType: 'object',
      required: [
        'displayName',
        'phoneE164',
        'searchNormalized',
        'savedAddresses',
        'version',
        'createdAt',
        'updatedAt',
      ],
      properties: {
        displayName: { bsonType: 'string' },
        phoneE164: { bsonType: 'string', pattern: '^\\+[1-9]\\d{7,14}$' },
        searchNormalized: { bsonType: 'string' },
        savedAddresses: { bsonType: 'array', items: addressSchema },
        version: { bsonType: 'int' },
        createdAt: { bsonType: 'date' },
        updatedAt: { bsonType: 'date' },
      },
    },
  },
  products: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['sku', 'name', 'defaultPriceCents', 'active', 'createdAt', 'updatedAt'],
      properties: {
        sku: { enum: ['TRAY', 'INDIVIDUAL'] },
        name: { bsonType: 'string' },
        defaultPriceCents: { bsonType: 'int', minimum: 0 },
        active: { bsonType: 'bool' },
        createdAt: { bsonType: 'date' },
        updatedAt: { bsonType: 'date' },
      },
    },
  },
  orders: {
    $jsonSchema: {
      bsonType: 'object',
      required: [
        'orderNumber',
        'businessDate',
        'customerId',
        'customerSnapshot',
        'fulfillment',
        'items',
        'feeCents',
        'discountCents',
        'currency',
        'state',
        'version',
        'paymentLedgerVersion',
        'createdAt',
        'createdBy',
        'updatedAt',
        'updatedBy',
      ],
      properties: {
        orderNumber: { bsonType: 'string' },
        creationIdempotencyKey: { bsonType: 'string' },
        businessDate: { bsonType: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        customerId: { bsonType: 'objectId' },
        customerSnapshot: {
          bsonType: 'object',
          required: ['displayName', 'phoneE164'],
          properties: {
            displayName: { bsonType: 'string' },
            phoneE164: { bsonType: 'string' },
          },
        },
        fulfillment: { enum: ['delivery', 'pickup'] },
        addressSnapshot: {
          bsonType: 'object',
          required: ['label', 'line1', 'city', 'state', 'postalCode'],
          properties: {
            label: { bsonType: 'string' },
            line1: { bsonType: 'string' },
            unit: { bsonType: 'string' },
            city: { bsonType: 'string' },
            state: { bsonType: 'string' },
            postalCode: { bsonType: 'string' },
            notes: { bsonType: 'string' },
          },
        },
        requestedWindow: {
          bsonType: 'object',
          required: ['startUtc', 'endUtc', 'startLocal', 'endLocal'],
          properties: {
            startUtc: { bsonType: 'date' },
            endUtc: { bsonType: 'date' },
            startLocal: { bsonType: 'string' },
            endLocal: { bsonType: 'string' },
          },
        },
        deliveryInstructions: { bsonType: 'string' },
        customerNotes: { bsonType: 'string' },
        items: {
          bsonType: 'array',
          minItems: 1,
          items: {
            bsonType: 'object',
            required: [
              'itemId',
              'productSku',
              'productName',
              'unitPriceCents',
              'proteinOption',
              'note',
              'allergyFlag',
              'kitchenState',
            ],
            properties: {
              itemId: { bsonType: 'string' },
              productSku: { enum: ['TRAY', 'INDIVIDUAL'] },
              productName: { bsonType: 'string' },
              unitPriceCents: { bsonType: 'int', minimum: 0 },
              proteinOption: { enum: ['regular', 'beef_only', 'no_shrimp', 'custom'] },
              note: { bsonType: 'string' },
              allergyFlag: { bsonType: 'bool' },
              kitchenState: { enum: ['pending', 'prepared', 'packed'] },
              preparedAt: { bsonType: 'date' },
              preparedBy: { bsonType: 'string' },
              packedAt: { bsonType: 'date' },
              packedBy: { bsonType: 'string' },
            },
          },
        },
        feeCents: { bsonType: 'int', minimum: 0 },
        discountCents: { bsonType: 'int', minimum: 0 },
        currency: { enum: ['USD'] },
        state: { enum: ['open', 'assigned', 'delivered', 'picked_up', 'canceled'] },
        tripId: { bsonType: 'objectId' },
        version: { bsonType: 'int', minimum: 0 },
        paymentLedgerVersion: { bsonType: 'int', minimum: 0 },
        createdAt: { bsonType: 'date' },
        createdBy: { bsonType: 'string' },
        updatedAt: { bsonType: 'date' },
        updatedBy: { bsonType: 'string' },
        fulfilledAt: { bsonType: 'date' },
        canceledAt: { bsonType: 'date' },
        cancellationReason: { bsonType: 'string' },
      },
    },
  },
  paymentEvents: {
    $jsonSchema: {
      bsonType: 'object',
      required: [
        'idempotencyKey',
        'orderId',
        'kind',
        'cents',
        'method',
        'receivedAt',
        'recordedBy',
        'createdAt',
      ],
      properties: {
        idempotencyKey: { bsonType: 'string' },
        orderId: { bsonType: 'objectId' },
        tripId: { bsonType: 'objectId' },
        kind: { enum: ['receipt', 'refund'] },
        cents: { bsonType: 'int', minimum: 1 },
        method: { enum: ['cash', 'zelle', 'venmo', 'other'] },
        receivedAt: { bsonType: 'date' },
        recordedBy: { bsonType: 'string' },
        note: { bsonType: 'string' },
        reason: { bsonType: 'string' },
        reversesId: { bsonType: 'objectId' },
        createdAt: { bsonType: 'date' },
      },
    },
  },
  auditEvents: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['actorId', 'action', 'entityType', 'entityId', 'timestamp', 'changedFields'],
      properties: {
        actorId: { bsonType: 'string' },
        action: { bsonType: 'string' },
        entityType: {
          enum: ['user', 'customer', 'product', 'order', 'paymentEvent', 'trip', 'settings'],
        },
        entityId: { bsonType: 'string' },
        timestamp: { bsonType: 'date' },
        changedFields: { bsonType: 'array', items: { bsonType: 'string' } },
        requestId: { bsonType: 'string' },
      },
    },
  },
  counters: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['sequence'],
      properties: { sequence: { bsonType: 'int', minimum: 0 } },
    },
  },
  trips: {
    $jsonSchema: {
      bsonType: 'object',
      required: [
        'driverId',
        'businessDate',
        'status',
        'stops',
        'version',
        'createdAt',
        'updatedAt',
      ],
      properties: {
        driverId: { bsonType: 'objectId' },
        businessDate: { bsonType: 'string' },
        status: { enum: ['planning', 'active', 'returning', 'closed'] },
        activeKey: { bsonType: 'string' },
        stops: { bsonType: 'array' },
        version: { bsonType: 'int' },
        createdAt: { bsonType: 'date' },
        updatedAt: { bsonType: 'date' },
      },
    },
  },
};

export async function migrateDatabase(db: Db) {
  const existing = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map(
      (collection) => collection.name,
    ),
  );

  for (const [name, validator] of Object.entries(collectionValidators)) {
    if (existing.has(name)) {
      await db.command({
        collMod: name,
        validator,
        validationLevel: 'strict',
        validationAction: 'error',
      });
    } else {
      await db.createCollection(name, {
        validator,
        validationLevel: 'strict',
        validationAction: 'error',
      });
    }
  }

  await Promise.all([
    db.collection('users').createIndex({ emailNormalized: 1 }, { unique: true }),
    db.collection('customers').createIndex({ searchNormalized: 1 }),
    db.collection('customers').createIndex({ phoneE164: 1 }),
    db
      .collection('customers')
      .createIndex({ displayName: 'text', phoneE164: 'text' }, { name: 'customer_search_text' }),
    db.collection('products').createIndex({ sku: 1 }, { unique: true }),
    db.collection('orders').createIndex({ orderNumber: 1 }, { unique: true }),
    db
      .collection('orders')
      .createIndex(
        { creationIdempotencyKey: 1 },
        { unique: true, partialFilterExpression: { creationIdempotencyKey: { $type: 'string' } } },
      ),
    db.collection('orders').createIndex({ businessDate: 1, state: 1 }),
    db.collection('orders').createIndex({ customerId: 1, businessDate: -1 }),
    db.collection('orders').createIndex({ tripId: 1 }),
    db.collection('paymentEvents').createIndex({ idempotencyKey: 1 }, { unique: true }),
    db.collection('paymentEvents').createIndex({ orderId: 1, receivedAt: -1 }),
    db.collection('paymentEvents').createIndex({ receivedAt: -1, method: 1 }),
    db.collection('auditEvents').createIndex({ entityType: 1, entityId: 1, timestamp: -1 }),
    db.collection('auditEvents').createIndex({ timestamp: -1 }),
    db.collection('trips').createIndex({ driverId: 1, status: 1 }),
    db
      .collection('trips')
      .createIndex(
        { driverId: 1, activeKey: 1 },
        { unique: true, partialFilterExpression: { activeKey: { $type: 'string' } } },
      ),
  ]);

  const now = new Date();
  await Promise.all([
    db.collection('products').updateOne(
      { sku: 'TRAY' },
      {
        $setOnInsert: {
          sku: 'TRAY',
          name: 'Party Tray',
          defaultPriceCents: 6000,
          active: true,
          createdAt: now,
        },
        $set: { updatedAt: now },
      },
      { upsert: true },
    ),
    db.collection('products').updateOne(
      { sku: 'INDIVIDUAL' },
      {
        $setOnInsert: {
          sku: 'INDIVIDUAL',
          name: 'Individual Portion',
          defaultPriceCents: 1500,
          active: true,
          createdAt: now,
        },
        $set: { updatedAt: now },
      },
      { upsert: true },
    ),
  ]);
}
