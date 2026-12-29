import 'server-only';

import {
  FLAN_SKU,
  flanFreeAllocationByIndex,
  itemFulfillmentQuantity,
  itemPromotionFreeQuantity,
  itemQuantity,
} from '@/lib/menu';
import { ObjectId, type ClientSession, type Db } from 'mongodb';

import { z } from 'zod';

import type { Session } from '@/server/session';
import { getDb, getMongoClientPromise } from '@/server/db/mongo';
import type {
  OrderDocument,
  OrderItemDocument,
  CounterDocument,
  PaymentEventDocument,
  ProductDocument,
} from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound, ServiceError } from '@/server/services/errors';
import { requireCustomer } from '@/server/services/customers';
import { getProductsBySku } from '@/server/services/products';
import {
  listPaymentsForOrders,
  netPaymentCents,
  orderTotalCents,
} from '@/server/services/payments';
import { resolveLocationText } from '@/server/services/locations';
import type { LocationSnapshot } from '@/server/db/types';
import {
  objectIdSchema,
  orderInputSchema,
  updateOrderInputSchema,
} from '@/server/services/validation';

function ordersCollection(db: Db) {
  return db.collection<OrderDocument>('orders');
}

async function resolveLocation(
  db: Db,
  input: {
    fulfillment: 'delivery' | 'pickup';
    locationText?: string;
    locationId?: string;
    unit?: string;
  },
): Promise<LocationSnapshot | undefined> {
  if (input.fulfillment === 'pickup') return undefined;
  const unit = input.unit?.trim() || undefined;

  // An explicit Address Book selection always wins — the user confirmed it.
  if (input.locationId) {
    const location = await db
      .collection('locations')
      .findOne({ _id: new ObjectId(input.locationId), archivedAt: { $exists: false } });
    if (!location) throw new ServiceError('Saved location not found', 'validation');
    return {
      text: input.locationText?.trim() || location.displayName,
      locationId: location._id,
      resolution: 'saved',
      formattedAddress: location.formattedAddress,
      googleMapsUrl: location.googleMapsUrl,
      placeId: location.placeId,
      lat: location.lat,
      lng: location.lng,
      verified: location.verification !== 'unverified',
      unit,
      resolvedAt: new Date(),
    };
  }

  const text = input.locationText?.trim() ?? '';
  if (!text) throw new ServiceError('Delivery requires a location', 'validation');
  const { snapshot } = await resolveLocationText(db, text);
  return { ...snapshot, unit };
}

function buildItems(
  inputItems: Array<{
    itemId?: string;
    productSku: OrderItemDocument['productSku'];
    quantity: number;
    customName?: string;
    customPriceCents?: number;
    proteinOption?: OrderItemDocument['proteinOption'];
    note: string;
    allergyFlag: boolean;
  }>,
  products: Map<string, ProductDocument>,
  existingItems: OrderItemDocument[] = [],
): OrderItemDocument[] {
  // Promotion snapshots are immutable while the paid flan lines themselves
  // are unchanged. This mirrors price snapshot behavior: editing a note or a
  // non-flan line must not apply future promotion-rule changes retroactively.
  // Once a flan line is added, removed, or its paid quantity changes, the
  // edited order is recalculated under the current order-level promotion.
  const inputFlans = inputItems.filter((input) => input.productSku === FLAN_SKU);
  const existingFlans = existingItems.filter((item) => item.productSku === FLAN_SKU);
  const preserveFlanPromotionSnapshots =
    inputFlans.length === existingFlans.length &&
    inputFlans.every((input) => {
      const existing = input.itemId
        ? existingItems.find((item) => item.itemId === input.itemId)
        : undefined;
      return (
        existing?.productSku === FLAN_SKU && itemQuantity(existing) === input.quantity
      );
    });

  const items = inputItems.map((input) => {
    const existing = input.itemId
      ? existingItems.find((item) => item.itemId === input.itemId)
      : undefined;

    if (input.productSku === 'CUSTOM') {
      const name = input.customName ?? '';
      const price = input.customPriceCents ?? 0;
      const unchanged =
        existing &&
        existing.productSku === 'CUSTOM' &&
        existing.productName === name &&
        existing.unitPriceCents === price &&
        itemQuantity(existing) === input.quantity &&
        existing.note === input.note &&
        existing.allergyFlag === input.allergyFlag;
      return {
        itemId: existing?.itemId ?? crypto.randomUUID(),
        productSku: 'CUSTOM' as const,
        productName: name,
        unitPriceCents: price,
        quantity: input.quantity,
        note: input.note,
        allergyFlag: input.allergyFlag,
        kitchenState: unchanged ? existing.kitchenState : ('pending' as const),
        preparedAt: unchanged ? existing.preparedAt : undefined,
        preparedBy: unchanged ? existing.preparedBy : undefined,
        packedAt: unchanged ? existing.packedAt : undefined,
        packedBy: unchanged ? existing.packedBy : undefined,
      };
    }

    const product = products.get(input.productSku);
    const unchanged =
      existing &&
      existing.productSku === input.productSku &&
      existing.proteinOption === input.proteinOption &&
      itemQuantity(existing) === input.quantity &&
      existing.note === input.note &&
      existing.allergyFlag === input.allergyFlag;

    // Unchanged legacy lines keep their snapshots even though their products
    // are now inactive — editing an old order must never silently rewrite or
    // reject its history. Lines whose product is inactive always keep their
    // snapshot as long as the sku itself is unchanged (notes, allergy flags,
    // and quantities may still be edited); brand-new lines always require an
    // active catalog product.
    const legacySnapshot =
      !product?.active && existing && existing.productSku === input.productSku;
    if (!unchanged && !legacySnapshot && (!product || !product.active)) {
      throw new ServiceError(`Product ${input.productSku} is not active`, 'validation');
    }

    return {
      itemId: existing?.itemId ?? crypto.randomUUID(),
      productSku: input.productSku,
      productName: unchanged || legacySnapshot ? existing.productName : product!.name,
      unitPriceCents: unchanged || legacySnapshot ? existing.unitPriceCents : product!.defaultPriceCents,
      quantity: input.quantity,
      unitLabel: unchanged || legacySnapshot ? existing.unitLabel : product!.unitLabel,
      ...(input.proteinOption ? { proteinOption: input.proteinOption } : {}),
      note: input.note,
      allergyFlag: input.allergyFlag,
      kitchenState: unchanged ? existing.kitchenState : ('pending' as const),
      preparedAt: unchanged ? existing.preparedAt : undefined,
      preparedBy: unchanged ? existing.preparedBy : undefined,
      packedAt: unchanged ? existing.packedAt : undefined,
      packedBy: unchanged ? existing.packedBy : undefined,
    };
  });

  // Server-authoritative promotion snapshot: clients submit only paid flan
  // quantities. Free units are calculated once across every flan line in the
  // order, then distributed deterministically so each physical line quantity
  // is explicit in the immutable order snapshot.
  const freeAllocations = flanFreeAllocationByIndex(items);
  return items.map((item, index) => {
    if (item.productSku !== FLAN_SKU) return item;
    const existing = existingItems.find((candidate) => candidate.itemId === item.itemId);
    const freeQuantity =
      preserveFlanPromotionSnapshots && existing
        ? itemPromotionFreeQuantity(existing)
        : (freeAllocations.get(index) ?? 0);
    const fulfillmentQuantity = itemQuantity(item) + freeQuantity;
    const withPromotion: OrderItemDocument = {
      ...item,
      promotionFreeQuantity: freeQuantity,
      fulfillmentQuantity,
    };
    const physicalQuantityUnchanged =
      existing &&
      itemPromotionFreeQuantity(existing) === freeQuantity &&
      itemFulfillmentQuantity(existing) === fulfillmentQuantity;
    if (physicalQuantityUnchanged) return withPromotion;
    return {
      ...withPromotion,
      kitchenState: 'pending' as const,
      preparedAt: undefined,
      preparedBy: undefined,
      packedAt: undefined,
      packedBy: undefined,
    };
  });
}

async function buildOrderFields(
  input: ReturnType<typeof orderInputSchema.parse>,
  existingItems: OrderItemDocument[] = [],
) {
  const customer = await requireCustomer(new ObjectId(input.customerId));
  const products = await getProductsBySku();
  const locationSnapshot = await resolveLocation(await getDb(), input);
  const items = buildItems(input.items, products, existingItems);
  const fields = {
    businessDate: input.businessDate,
    customerId: customer._id,
    customerSnapshot: { displayName: customer.displayName, phoneE164: customer.phoneE164 },
    fulfillment: input.fulfillment,
    locationSnapshot,
    deliveryTimeLocal: input.deliveryTime,
    deliveryInstructions: input.deliveryInstructions,
    customerNotes: input.customerNotes,
    items,
    feeCents: input.feeCents,
    discountCents: input.discountCents,
    currency: 'USD' as const,
  };
  orderTotalCents(fields);
  return fields;
}

async function nextOrderNumber(db: Db, businessDate: string, session: ClientSession) {
  const key = `order:${businessDate}`;
  const counter = await db
    .collection<CounterDocument>('counters')
    .findOneAndUpdate(
      { _id: key },
      { $inc: { sequence: 1 } },
      { upsert: true, returnDocument: 'after', session },
    );
  const sequence = counter?.sequence ?? 1;
  return `BC-${businessDate.replaceAll('-', '')}-${String(sequence).padStart(4, '0')}`;
}

async function insertDepositInTransaction({
  db,
  session,
  actor,
  order,
  deposit,
}: {
  db: Db;
  session: ClientSession;
  actor: Session;
  order: OrderDocument;
  deposit: NonNullable<ReturnType<typeof orderInputSchema.parse>['deposit']>;
}) {
  const total = orderTotalCents(order);
  if (deposit.amountCents > total) throw conflict('Deposit cannot exceed the order total');
  const now = new Date();
  const event: Omit<PaymentEventDocument, '_id'> = {
    idempotencyKey: deposit.idempotencyKey,
    orderId: order._id,
    kind: 'receipt',
    cents: deposit.amountCents,
    method: deposit.method,
    receivedAt: deposit.receivedAt ? new Date(deposit.receivedAt) : now,
    recordedBy: actor.device,
    note: deposit.note,
    createdAt: now,
  };
  const inserted = await db
    .collection<PaymentEventDocument>('paymentEvents')
    .insertOne(event as PaymentEventDocument, { session });
  await db
    .collection<OrderDocument>('orders')
    .updateOne(
      { _id: order._id },
      { $inc: { paymentLedgerVersion: 1 }, $set: { updatedAt: now, updatedBy: actor.device } },
      { session },
    );
  await writeAudit(
    db,
    actor,
    {
      action: 'payment.record',
      entityType: 'paymentEvent',
      entityId: inserted.insertedId.toString(),
      changedFields: ['kind', 'cents', 'method', 'receivedAt'],
    },
    session,
  );
}

export async function createOrder(actor: Session, rawInput: unknown) {
  const input = orderInputSchema.parse(rawInput);
  const client = await getMongoClientPromise();
  const db = await getDb();
  if (input.creationIdempotencyKey) {
    const existing = await ordersCollection(db).findOne({
      creationIdempotencyKey: input.creationIdempotencyKey,
    });
    if (existing) return existing._id.toString();
  }
  const fields = await buildOrderFields(input);
  const now = new Date();
  let createdId: ObjectId | undefined;

  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const orderNumber = await nextOrderNumber(db, input.businessDate, session);
      const order: Omit<OrderDocument, '_id'> = {
        ...fields,
        orderNumber,
        creationIdempotencyKey: input.creationIdempotencyKey ?? crypto.randomUUID(),
        state: 'open',
        version: 1,
        paymentLedgerVersion: 0,
        createdAt: now,
        createdBy: actor.device,
        updatedAt: now,
        updatedBy: actor.device,
      };
      const inserted = await ordersCollection(db).insertOne(order as OrderDocument, { session });
      createdId = inserted.insertedId;
      await writeAudit(
        db,
        actor,
        {
          action: 'order.create',
          entityType: 'order',
          entityId: inserted.insertedId.toString(),
          changedFields: ['customerSnapshot', 'fulfillment', 'items', 'feeCents', 'discountCents'],
        },
        session,
      );
      if (input.deposit) {
        await insertDepositInTransaction({
          db,
          session,
          actor,
          order: { ...order, _id: inserted.insertedId },
          deposit: input.deposit,
        });
      }
    });
  } finally {
    await session.endSession();
  }

  if (!createdId) throw new Error('Order creation did not complete');
  return createdId.toString();
}

export async function updateOrder(actor: Session, orderIdInput: unknown, rawInput: unknown) {
  const orderId = objectIdSchema.parse(orderIdInput);
  const input = updateOrderInputSchema.parse(rawInput);
  const db = await getDb();
  const existing = await ordersCollection(db).findOne({ _id: new ObjectId(orderId) });
  if (!existing) throw notFound('Order not found');
  if (existing.deletedAt) throw conflict('Cannot edit a deleted order');
  if (existing.state !== 'open') throw conflict('Only unassigned open orders can be edited in M1');
  const fields = await buildOrderFields(input, existing.items);
  const payments = await db
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ orderId: existing._id })
    .toArray();
  if (netPaymentCents(payments) > orderTotalCents(fields)) {
    throw conflict('Order total cannot be reduced below amount already collected; refund first');
  }
  const now = new Date();
  const result = await ordersCollection(db).updateOne(
    { _id: existing._id, version: input.expectedVersion, state: 'open' },
    { $set: { ...fields, updatedAt: now, updatedBy: actor.device }, $inc: { version: 1 } },
  );
  if (result.matchedCount === 0)
    throw conflict('Order was changed by someone else. Refresh before saving.');
  await writeAudit(db, actor, {
    action: 'order.update',
    entityType: 'order',
    entityId: orderId,
    changedFields: ['customerSnapshot', 'fulfillment', 'items', 'feeCents', 'discountCents'],
  });
}

export async function cancelOrder(
  actor: Session,
  orderIdInput: unknown,
  input: { expectedVersion: number; reason: string },
) {
  const orderId = objectIdSchema.parse(orderIdInput);
  if (!input.reason?.trim())
    throw new ServiceError('Cancellation reason is required', 'validation');
  const db = await getDb();
  const now = new Date();
  const result = await ordersCollection(db).updateOne(
    { _id: new ObjectId(orderId), version: input.expectedVersion, state: 'open' },
    {
      $set: {
        state: 'canceled',
        canceledAt: now,
        cancellationReason: input.reason.trim(),
        updatedAt: now,
        updatedBy: actor.device,
      },
      $inc: { version: 1 },
    },
  );
  if (result.matchedCount === 0)
    throw conflict('Order cannot be canceled in its current state/version');
  await writeAudit(db, actor, {
    action: 'order.cancel',
    entityType: 'order',
    entityId: orderId,
    changedFields: ['state', 'cancellationReason'],
  });
}

export async function duplicateOrder(actor: Session, orderIdInput: unknown, targetDate?: string) {
  const orderId = objectIdSchema.parse(orderIdInput);
  const existing = await getOrder(orderId);
  const input = {
    customerId: existing.customerId.toString(),
    businessDate: targetDate || existing.businessDate,
    fulfillment: existing.fulfillment,
    locationText: existing.locationSnapshot?.text ?? '',
    locationId: existing.locationSnapshot?.locationId?.toString(),
    unit: existing.locationSnapshot?.unit ?? '',
    deliveryTime: existing.deliveryTimeLocal ?? existing.requestedWindow?.startLocal,
    deliveryInstructions: existing.deliveryInstructions,
    customerNotes: existing.customerNotes,
    items: existing.items.map((item) => ({
      productSku: item.productSku,
      proteinOption: item.proteinOption,
      note: item.note,
      allergyFlag: item.allergyFlag,
    })),
    feeCents: existing.feeCents,
    discountCents: existing.discountCents,
  };
  return createOrder(actor, input);
}

const resolveLocationInputSchema = z
  .object({
    text: z.string().trim().max(500).default(''),
    confirmManual: z.boolean().default(false),
    saveAsLocationName: z.string().trim().max(160).default(''),
    unit: z.string().trim().max(120).optional(),
    expectedVersion: z.number().int().min(1),
  })
  .superRefine((value, context) => {
    if (!value.text && !value.confirmManual) {
      context.addIssue({
        code: 'custom',
        path: ['text'],
        message: 'Enter a Google Maps link or address, or confirm the existing one',
      });
    }
  });

/**
 * Resolve or re-resolve an order's delivery location after creation.
 * Independent of kitchen, payment, and fulfillment state. Optionally saves
 * the resolved location to the shared Address Book.
 */
export async function resolveOrderLocation(
  actor: Session,
  orderIdInput: unknown,
  rawInput: unknown,
) {
  const orderId = objectIdSchema.parse(orderIdInput);
  const input = resolveLocationInputSchema.parse(rawInput);
  const db = await getDb();
  const existing = await ordersCollection(db).findOne({ _id: new ObjectId(orderId) });
  if (!existing) throw notFound('Order not found');
  if (existing.deletedAt) throw conflict('Cannot resolve location on a deleted order');
  if (existing.state === 'canceled') throw conflict('Cannot resolve location on a canceled order');
  if (existing.state === 'delivered' || existing.state === 'picked_up') {
    throw conflict('Order is already fulfilled');
  }
  if (existing.fulfillment !== 'delivery') throw conflict('Only delivery orders have locations');

  const baseText = input.text || existing.locationSnapshot?.text || '';
  const { snapshot } = await resolveLocationText(db, baseText);
  let locationSnapshot: LocationSnapshot = {
    ...snapshot,
    unit: input.unit?.trim() || existing.locationSnapshot?.unit || undefined,
  };

  // Manual confirmation: a human vouches that the entered address is usable.
  if (
    input.confirmManual &&
    !locationSnapshot.verified &&
    locationSnapshot.resolution !== 'unresolved'
  ) {
    locationSnapshot = { ...locationSnapshot, verified: true, resolvedAt: new Date() };
  }
  // Manual confirmation of a bare name is meaningless without more data.
  if (input.confirmManual && locationSnapshot.resolution === 'unresolved') {
    throw new ServiceError(
      'This text is not a recognizable address. Paste a Google Maps link or enter a street address first.',
      'validation',
    );
  }

  // Optionally save to the shared Address Book and link it.
  if (input.saveAsLocationName) {
    const { createLocation } = await import('@/server/services/locations');
    const newLocationId = await createLocation(actor, {
      displayName: input.saveAsLocationName,
      aliases: [],
      originalText: baseText,
      formattedAddress: locationSnapshot.formattedAddress ?? '',
      googleMapsUrl: locationSnapshot.googleMapsUrl ?? '',
      lat: locationSnapshot.lat,
      lng: locationSnapshot.lng,
      verification: locationSnapshot.verified ? 'manual' : 'unverified',
      deliveryInstructions: '',
    });
    locationSnapshot = {
      ...locationSnapshot,
      locationId: new ObjectId(newLocationId),
      resolution: 'saved',
    };
  }

  const now = new Date();
  const result = await ordersCollection(db).updateOne(
    { _id: existing._id, version: input.expectedVersion },
    { $set: { locationSnapshot, updatedAt: now, updatedBy: actor.device }, $inc: { version: 1 } },
  );
  if (result.matchedCount === 0)
    throw conflict('Order was changed by someone else. Refresh before saving.');
  await writeAudit(db, actor, {
    action: 'order.resolveLocation',
    entityType: 'order',
    entityId: orderId,
    changedFields: ['locationSnapshot'],
  });
}

/**
 * Adopt the current version of a saved Address Book location into an open
 * order — explicit, never silent. Used when a saved location is corrected.
 */
export async function adoptSavedLocation(
  actor: Session,
  orderIdInput: unknown,
  input: { expectedVersion: number },
) {
  const orderId = objectIdSchema.parse(orderIdInput);
  const db = await getDb();
  const existing = await ordersCollection(db).findOne({ _id: new ObjectId(orderId) });
  if (!existing) throw notFound('Order not found');
  if (existing.deletedAt) throw conflict('Cannot update a deleted order');
  if (existing.state !== 'open') throw conflict('Only open orders can adopt location updates');
  const snapshot = existing.locationSnapshot;
  if (!snapshot?.locationId) throw conflict('Order is not linked to a saved location');
  const location = await db
    .collection('locations')
    .findOne({ _id: snapshot.locationId, archivedAt: { $exists: false } });
  if (!location) throw notFound('Saved location not found or archived');
  const updated: LocationSnapshot = {
    ...snapshot,
    formattedAddress: location.formattedAddress,
    googleMapsUrl: location.googleMapsUrl,
    placeId: location.placeId,
    lat: location.lat,
    lng: location.lng,
    verified: location.verification !== 'unverified',
    resolvedAt: new Date(),
  };
  const now = new Date();
  const result = await ordersCollection(db).updateOne(
    { _id: existing._id, version: input.expectedVersion, state: 'open' },
    {
      $set: { locationSnapshot: updated, updatedAt: now, updatedBy: actor.device },
      $inc: { version: 1 },
    },
  );
  if (result.matchedCount === 0)
    throw conflict('Order was changed by someone else. Refresh before saving.');
  await writeAudit(db, actor, {
    action: 'order.adoptLocation',
    entityType: 'order',
    entityId: orderId,
    changedFields: ['locationSnapshot'],
  });
}

export async function getOrder(orderIdInput: unknown) {
  const orderId = objectIdSchema.parse(orderIdInput);
  const order = await ordersCollection(await getDb()).findOne({ _id: new ObjectId(orderId) });
  if (!order) throw notFound('Order not found');
  return order;
}

export async function listOrdersWithPayments(businessDate: string) {
  const db = await getDb();
  const orders = await ordersCollection(db)
    .find({ businessDate, deletedAt: { $exists: false } })
    .sort({ createdAt: 1 })
    .toArray();
  const payments = await listPaymentsForOrders(orders.map((order) => order._id));
  const byOrder = new Map<string, PaymentEventDocument[]>();
  for (const payment of payments) {
    const key = payment.orderId.toString();
    byOrder.set(key, [...(byOrder.get(key) ?? []), payment]);
  }
  return orders.map((order) => {
    const events = byOrder.get(order._id.toString()) ?? [];
    const paidCents = netPaymentCents(events);
    const totalCents = orderTotalCents(order);
    return { order, payments: events, totalCents, paidCents, balanceCents: totalCents - paidCents };
  });
}

export async function listCustomerOrders(customerIdInput: unknown, limit = 25) {
  const customerId = objectIdSchema.parse(customerIdInput);
  return ordersCollection(await getDb())
    .find({ customerId: new ObjectId(customerId), deletedAt: { $exists: false } })
    .sort({ businessDate: -1, createdAt: -1 })
    .limit(Math.min(limit, 100))
    .toArray();
}
