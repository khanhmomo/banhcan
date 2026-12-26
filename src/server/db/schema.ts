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
        locationSnapshot: {
          bsonType: 'object',
          required: ['text', 'resolution', 'verified'],
          properties: {
            text: { bsonType: 'string' },
            locationId: { bsonType: 'objectId' },
            resolution: { enum: ['saved', 'link', 'street', 'unresolved'] },
            formattedAddress: { bsonType: 'string' },
            googleMapsUrl: { bsonType: 'string' },
            placeId: { bsonType: 'string' },
            lat: { bsonType: 'double' },
            lng: { bsonType: 'double' },
            verified: { bsonType: 'bool' },
            unit: { bsonType: 'string' },
            resolvedAt: { bsonType: 'date' },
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
        deletedAt: { bsonType: 'date' },
        deletedBy: { bsonType: 'string' },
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
        kind: { enum: ['receipt', 'refund', 'tip', 'tip_reversal'] },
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
      required: ['actor', 'action', 'entityType', 'entityId', 'timestamp', 'changedFields'],
      properties: {
        actor: { bsonType: 'string' },
        action: { bsonType: 'string' },
        entityType: {
          enum: ['customer', 'product', 'order', 'paymentEvent', 'trip', 'settings', 'location'],
        },
        entityId: { bsonType: 'string' },
        timestamp: { bsonType: 'date' },
        changedFields: { bsonType: 'array', items: { bsonType: 'string' } },
        requestId: { bsonType: 'string' },
      },
    },
  },
  rateLimits: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['count', 'windowStart'],
      properties: {
        count: { bsonType: 'int', minimum: 0 },
        windowStart: { bsonType: 'date' },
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
        'tripNumber',
        'device',
        'businessDate',
        'status',
        'originSnapshot',
        'stops',
        'routeMetadata',
        'version',
        'startedAt',
        'createdAt',
        'updatedAt',
      ],
      properties: {
        tripNumber: { bsonType: 'string' },
        device: { bsonType: 'string' },
        businessDate: { bsonType: 'string' },
        status: { enum: ['active', 'returning', 'closed', 'canceled'] },
        activeKey: { bsonType: 'string' },
        originSnapshot: { bsonType: 'object' },
        stops: { bsonType: 'array' },
        routeMetadata: { bsonType: 'object' },
        version: { bsonType: 'int' },
        startedAt: { bsonType: 'date' },
        returnedAt: { bsonType: 'date' },
        endedAt: { bsonType: 'date' },
        createdAt: { bsonType: 'date' },
        updatedAt: { bsonType: 'date' },
      },
    },
  },

  settings: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['_id', 'updatedAt', 'updatedBy'],
      properties: {
        text: { bsonType: 'string' },
        formattedAddress: { bsonType: 'string' },
        googleMapsUrl: { bsonType: 'string' },
        placeId: { bsonType: 'string' },
        lat: { bsonType: 'double' },
        lng: { bsonType: 'double' },
        updatedAt: { bsonType: 'date' },
        updatedBy: { bsonType: 'string' },
      },
    },
  },

  locations: {
    $jsonSchema: {
      bsonType: 'object',
      required: [
        'displayName',
        'aliases',
        'normalizedNames',
        'originalText',
        'verification',
        'version',
        'createdAt',
        'updatedAt',
      ],
      properties: {
        displayName: { bsonType: 'string' },
        aliases: { bsonType: 'array', items: { bsonType: 'string' } },
        normalizedNames: { bsonType: 'array', items: { bsonType: 'string' } },
        originalText: { bsonType: 'string' },
        formattedAddress: { bsonType: 'string' },
        googleMapsUrl: { bsonType: 'string' },
        placeId: { bsonType: 'string' },
        lat: { bsonType: 'double' },
        lng: { bsonType: 'double' },
        verification: { enum: ['unverified', 'manual', 'verified'] },
        deliveryInstructions: { bsonType: 'string' },
        archivedAt: { bsonType: 'date' },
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
    db.collection('orders').createIndex({ deletedAt: 1 }),
    db.collection('paymentEvents').createIndex({ idempotencyKey: 1 }, { unique: true }),
    db.collection('paymentEvents').createIndex({ orderId: 1, receivedAt: -1 }),
    db.collection('paymentEvents').createIndex({ receivedAt: -1, method: 1 }),
    db.collection('auditEvents').createIndex({ entityType: 1, entityId: 1, timestamp: -1 }),
    db.collection('auditEvents').createIndex({ timestamp: -1 }),
    db.collection('trips').createIndex({ device: 1, status: 1 }),
    db
      .collection('trips')
      .createIndex(
        { activeKey: 1 },
        { unique: true, partialFilterExpression: { activeKey: { $type: 'string' } } },
      ),
    db.collection('trips').createIndex({ businessDate: 1, status: 1 }),
    db
      .collection('trips')
      .createIndex(
        { creationIdempotencyKey: 1 },
        { unique: true, partialFilterExpression: { creationIdempotencyKey: { $type: 'string' } } },
      ),
    db.collection('locations').createIndex({ normalizedNames: 1 }),
    db.collection('locations').createIndex({ displayName: 1 }),
    db.collection('locations').createIndex({ archivedAt: 1 }),
  ]);

  // Data migration: remove the retired test-order classification. Records are
  // never deleted — previously classified orders simply become normal orders
  // and contribute to reports like any other. Idempotent.
  await db
    .collection('orders')
    .updateMany({ isTest: { $exists: true } }, { $unset: { isTest: '' } });
  await db
    .collection('trips')
    .updateMany({ isTest: { $exists: true } }, { $unset: { isTest: '' } });

  // Data migration: localize legacy English product names. The product catalog
  // is seeded in Vietnamese, but early databases stored English names — and
  // order items snapshot the product name at creation time. Update both the
  // catalog and historical snapshots so all system-generated text renders in
  // Vietnamese. Customer-entered notes are never touched: only exact product
  // name matches are replaced. Idempotent.
  const LEGACY_PRODUCT_NAMES: Record<string, string> = {
    'Party Tray': 'Khay lớn',
    'Individual Portion': 'Phần nhỏ',
  };
  for (const [legacy, localized] of Object.entries(LEGACY_PRODUCT_NAMES)) {
    await db.collection('products').updateMany({ name: legacy }, { $set: { name: localized } });
    await db
      .collection('orders')
      .updateMany(
        { 'items.productName': legacy },
        { $set: { 'items.$[item].productName': localized } },
        { arrayFilters: [{ 'item.productName': legacy }] } as never,
      );
    // Trip stops snapshot rendered notes that embed the product name.
    for (const field of ['stops.allergyNotes', 'stops.customNotes']) {
      const tripsWithLegacy = await db
        .collection('trips')
        .find({ [field]: legacy })
        .toArray();
      for (const trip of tripsWithLegacy) {
        let changed = false;
        const stops = (trip.stops ?? []).map((stop: Record<string, unknown>) => {
          const next = { ...stop };
          for (const key of ['allergyNotes', 'customNotes']) {
            if (Array.isArray(next[key])) {
              const replaced = (next[key] as string[]).map((entry) =>
                entry === legacy
                  ? localized
                  : entry.startsWith(`${legacy}: `)
                    ? `${localized}: ${entry.slice(legacy.length + 2)}`
                    : entry,
              );
              if (replaced.some((entry, i) => entry !== (next[key] as string[])[i])) {
                next[key] = replaced;
                changed = true;
              }
            }
          }
          return next;
        });
        if (changed) {
          await db.collection('trips').updateOne({ _id: trip._id }, { $set: { stops } });
        }
      }
    }
  }

  // Data migration: convert legacy one-order-per-stop trips to the grouped
  // stop model. Legacy stops carried the order fields flat on the stop
  // itself (orderId, status, customerName, …); the grouped model nests them
  // in stop.orders[] with a locationKey. Each legacy stop becomes exactly
  // one grouped stop containing one order — historical sequencing is
  // preserved, nothing is merged retroactively. Idempotent: stops that
  // already carry an orders array are untouched.
  const legacyStatusMap: Record<string, string> = {
    pending: 'pending',
    delivered: 'delivered',
    skipped: 'deferred',
    returned: 'returned',
    canceled: 'canceled',
  };
  const legacyTrips = await db
    .collection('trips')
    .find({ 'stops.0.orderId': { $exists: true }, 'stops.0.orders': { $exists: false } })
    .toArray();
  for (const trip of legacyTrips) {
    const stops = (trip.stops ?? []).map((stop: Record<string, unknown>, index: number) => {
      if (Array.isArray(stop.orders)) return stop; // already migrated
      const lat = typeof stop.lat === 'number' ? (stop.lat as number) : undefined;
      const lng = typeof stop.lng === 'number' ? (stop.lng as number) : undefined;
      const placeId = typeof stop.placeId === 'string' ? stop.placeId : undefined;
      const formatted =
        typeof stop.formattedAddress === 'string' ? stop.formattedAddress : undefined;
      const text = typeof stop.addressText === 'string' ? stop.addressText : '';
      const locationKey = placeId
        ? `pid:${placeId}`
        : lat !== undefined && lng !== undefined
          ? `geo:${lat.toFixed(4)},${lng.toFixed(4)}`
          : formatted
            ? `fa:${formatted.toLowerCase().trim()}`
            : `txt:${text.toLowerCase().trim()}`;
      const legacyStatus = typeof stop.status === 'string' ? stop.status : 'pending';
      return {
        stopId: typeof stop.stopId === 'string' ? stop.stopId : `legacy-${trip._id}-${index}`,
        sequence: typeof stop.sequence === 'number' ? stop.sequence : index,
        locationKey,
        addressText: text,
        ...(formatted ? { formattedAddress: formatted } : {}),
        ...(typeof stop.googleMapsUrl === 'string' ? { googleMapsUrl: stop.googleMapsUrl } : {}),
        ...(placeId ? { placeId } : {}),
        ...(lat !== undefined ? { lat } : {}),
        ...(lng !== undefined ? { lng } : {}),
        orders: [
          {
            orderId: stop.orderId,
            orderNumber: typeof stop.orderNumber === 'string' ? stop.orderNumber : '',
            customerName: typeof stop.customerName === 'string' ? stop.customerName : '',
            customerPhone: typeof stop.customerPhone === 'string' ? stop.customerPhone : '',
            ...(typeof stop.unit === 'string' && stop.unit ? { unit: stop.unit } : {}),
            deliveryInstructions:
              typeof stop.deliveryInstructions === 'string' ? stop.deliveryInstructions : '',
            itemsSummary: {
              trays: typeof stop.trays === 'number' ? stop.trays : 0,
              individuals: typeof stop.individuals === 'number' ? stop.individuals : 0,
              allergyNotes: Array.isArray(stop.allergyNotes) ? stop.allergyNotes : [],
              customNotes: Array.isArray(stop.customNotes) ? stop.customNotes : [],
            },
            totalCents: typeof stop.totalCents === 'number' ? stop.totalCents : 0,
            paidAtStartCents:
              typeof stop.paidAtStartCents === 'number' ? stop.paidAtStartCents : 0,
            ...(stop.requestedWindow ? { requestedWindow: stop.requestedWindow } : {}),
            status: legacyStatusMap[legacyStatus] ?? 'pending',
            ...(legacyStatus === 'delivered' ? { outcome: 'delivered_paid' } : {}),
            ...(stop.completedAt ? { completedAt: stop.completedAt } : {}),
            ...(typeof stop.exceptionType === 'string' && legacyStatus !== 'skipped'
              ? { exceptionType: stop.exceptionType }
              : legacyStatus === 'skipped'
                ? { exceptionType: 'deferred' }
                : {}),
            ...(typeof stop.exceptionReason === 'string'
              ? { exceptionReason: stop.exceptionReason }
              : {}),
          },
        ],
        legDistanceMeters: stop.legDistanceMeters ?? null,
        legDurationSeconds: stop.legDurationSeconds ?? null,
      };
    });
    await db.collection('trips').updateOne({ _id: trip._id }, { $set: { stops } });
  }

  const now = new Date();
  await Promise.all([
    db.collection('products').updateOne(
      { sku: 'TRAY' },
      {
        $setOnInsert: {
          sku: 'TRAY',
          name: 'Khay lớn',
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
          name: 'Phần nhỏ',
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
