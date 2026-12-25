import 'server-only';

import { ObjectId, type ClientSession, type Db } from 'mongodb';

import { assertActorRole, type Actor } from '@/server/auth/session';
import { getDb, getMongoClientPromise } from '@/server/db/mongo';
import type {
  AddressSnapshot,
  CustomerDocument,
  OrderDocument,
  OrderItemDocument,
  CounterDocument,
  PaymentEventDocument,
  ProductDocument,
  RequestedWindow,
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
import { chicagoLocalToUtc } from '@/server/services/time';
import {
  objectIdSchema,
  orderInputSchema,
  updateOrderInputSchema,
} from '@/server/services/validation';

function ordersCollection(db: Db) {
  return db.collection<OrderDocument>('orders');
}

function withoutEmpty<T extends Record<string, string | undefined>>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry)) as T;
}

function requestedWindow(input: {
  businessDate: string;
  requestedWindowStart?: string;
  requestedWindowEnd?: string;
}): RequestedWindow | undefined {
  if (!input.requestedWindowStart || !input.requestedWindowEnd) return undefined;
  return {
    startUtc: chicagoLocalToUtc(input.businessDate, input.requestedWindowStart),
    endUtc: chicagoLocalToUtc(input.businessDate, input.requestedWindowEnd),
    startLocal: input.requestedWindowStart,
    endLocal: input.requestedWindowEnd,
  };
}

function resolveAddress(
  customer: CustomerDocument,
  input: {
    fulfillment: 'delivery' | 'pickup';
    savedAddressId?: string;
    address?: {
      label: string;
      line1: string;
      unit?: string;
      city: string;
      state: string;
      postalCode: string;
      notes?: string;
    };
  },
): AddressSnapshot | undefined {
  if (input.fulfillment === 'pickup') return undefined;
  const saved = input.savedAddressId
    ? customer.savedAddresses.find((address) => address.id === input.savedAddressId)
    : undefined;
  const source = saved ?? input.address;
  if (!source) throw new ServiceError('Delivery requires an address', 'validation');
  return withoutEmpty({
    label: source.label,
    line1: source.line1,
    unit: source.unit || undefined,
    city: source.city,
    state: source.state,
    postalCode: source.postalCode,
    notes: source.notes || undefined,
  });
}

function buildItems(
  inputItems: Array<{
    itemId?: string;
    productSku: 'TRAY' | 'INDIVIDUAL';
    proteinOption: OrderItemDocument['proteinOption'];
    note: string;
    allergyFlag: boolean;
  }>,
  products: Map<'TRAY' | 'INDIVIDUAL', ProductDocument>,
  existingItems: OrderItemDocument[] = [],
): OrderItemDocument[] {
  return inputItems.map((input) => {
    const product = products.get(input.productSku);
    if (!product) throw new ServiceError(`Product ${input.productSku} is not active`, 'validation');
    const existing = input.itemId
      ? existingItems.find((item) => item.itemId === input.itemId)
      : undefined;
    const unchanged =
      existing &&
      existing.productSku === input.productSku &&
      existing.proteinOption === input.proteinOption &&
      existing.note === input.note &&
      existing.allergyFlag === input.allergyFlag;

    return {
      itemId: existing?.itemId ?? crypto.randomUUID(),
      productSku: product.sku,
      productName: unchanged ? existing.productName : product.name,
      unitPriceCents: unchanged ? existing.unitPriceCents : product.defaultPriceCents,
      proteinOption: input.proteinOption,
      note: input.note,
      allergyFlag: input.allergyFlag,
      kitchenState: unchanged ? existing.kitchenState : 'pending',
      preparedAt: unchanged ? existing.preparedAt : undefined,
      preparedBy: unchanged ? existing.preparedBy : undefined,
      packedAt: unchanged ? existing.packedAt : undefined,
      packedBy: unchanged ? existing.packedBy : undefined,
    };
  });
}

async function buildOrderFields(
  input: ReturnType<typeof orderInputSchema.parse>,
  existingItems: OrderItemDocument[] = [],
) {
  const customer = await requireCustomer(new ObjectId(input.customerId));
  const products = await getProductsBySku();
  const addressSnapshot = resolveAddress(customer, input);
  const items = buildItems(input.items, products, existingItems);
  const fields = {
    businessDate: input.businessDate,
    customerId: customer._id,
    customerSnapshot: { displayName: customer.displayName, phoneE164: customer.phoneE164 },
    fulfillment: input.fulfillment,
    addressSnapshot,
    requestedWindow: requestedWindow(input),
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
  actor: Actor;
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
    recordedBy: actor.id,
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
      { $inc: { paymentLedgerVersion: 1 }, $set: { updatedAt: now, updatedBy: actor.id } },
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

export async function createOrder(actor: Actor, rawInput: unknown) {
  assertActorRole(actor, ['owner', 'operator']);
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
        createdBy: actor.id,
        updatedAt: now,
        updatedBy: actor.id,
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

export async function updateOrder(actor: Actor, orderIdInput: unknown, rawInput: unknown) {
  assertActorRole(actor, ['owner', 'operator']);
  const orderId = objectIdSchema.parse(orderIdInput);
  const input = updateOrderInputSchema.parse(rawInput);
  const db = await getDb();
  const existing = await ordersCollection(db).findOne({ _id: new ObjectId(orderId) });
  if (!existing) throw notFound('Order not found');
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
    { $set: { ...fields, updatedAt: now, updatedBy: actor.id }, $inc: { version: 1 } },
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
  actor: Actor,
  orderIdInput: unknown,
  input: { expectedVersion: number; reason: string },
) {
  assertActorRole(actor, ['owner', 'operator']);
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
        updatedBy: actor.id,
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

export async function duplicateOrder(actor: Actor, orderIdInput: unknown, targetDate?: string) {
  assertActorRole(actor, ['owner', 'operator']);
  const orderId = objectIdSchema.parse(orderIdInput);
  const existing = await getOrder(orderId);
  const input = {
    customerId: existing.customerId.toString(),
    businessDate: targetDate || existing.businessDate,
    fulfillment: existing.fulfillment,
    address: existing.addressSnapshot
      ? {
          ...existing.addressSnapshot,
          unit: existing.addressSnapshot.unit ?? '',
          notes: existing.addressSnapshot.notes ?? '',
        }
      : undefined,
    requestedWindowStart: existing.requestedWindow?.startLocal,
    requestedWindowEnd: existing.requestedWindow?.endLocal,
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

export async function getOrder(orderIdInput: unknown) {
  const orderId = objectIdSchema.parse(orderIdInput);
  const order = await ordersCollection(await getDb()).findOne({ _id: new ObjectId(orderId) });
  if (!order) throw notFound('Order not found');
  return order;
}

export async function listOrdersWithPayments(businessDate: string) {
  const db = await getDb();
  const orders = await ordersCollection(db).find({ businessDate }).sort({ createdAt: 1 }).toArray();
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
    .find({ customerId: new ObjectId(customerId) })
    .sort({ businessDate: -1, createdAt: -1 })
    .limit(Math.min(limit, 100))
    .toArray();
}
