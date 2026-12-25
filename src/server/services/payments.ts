import 'server-only';

import { ObjectId, type ClientSession, type Db } from 'mongodb';

import { assertActorRole, type Actor } from '@/server/auth/session';
import { getDb, getMongoClientPromise } from '@/server/db/mongo';
import type { OrderDocument, PaymentEventDocument } from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound } from '@/server/services/errors';
import { paymentInputSchema, refundInputSchema } from '@/server/services/validation';

export function orderTotalCents(
  order: Pick<OrderDocument, 'items' | 'feeCents' | 'discountCents'>,
) {
  const subtotal = order.items.reduce((sum, item) => sum + item.unitPriceCents, 0);
  const total = subtotal + order.feeCents - order.discountCents;
  if (!Number.isSafeInteger(total) || total < 0)
    throw conflict('Discount cannot exceed subtotal plus delivery fee');
  return total;
}

export function netPaymentCents(events: Pick<PaymentEventDocument, 'kind' | 'cents'>[]) {
  return events.reduce(
    (sum, event) => sum + (event.kind === 'receipt' ? event.cents : -event.cents),
    0,
  );
}

async function paymentEvents(db: Db) {
  return db.collection<PaymentEventDocument>('paymentEvents');
}

async function netPaymentsInTransaction(db: Db, orderId: ObjectId, session: ClientSession) {
  const rows = await (
    await paymentEvents(db)
  )
    .aggregate<{ _id: string; cents: number }>(
      [{ $match: { orderId } }, { $group: { _id: '$kind', cents: { $sum: '$cents' } } }],
      { session },
    )
    .toArray();
  const receipts = rows.find((row) => row._id === 'receipt')?.cents ?? 0;
  const refunds = rows.find((row) => row._id === 'refund')?.cents ?? 0;
  return receipts - refunds;
}

function samePaymentOperation(
  existing: PaymentEventDocument,
  input: {
    orderId: ObjectId;
    kind: 'receipt' | 'refund';
    cents: number;
    method: string;
    receivedAt: Date;
  },
) {
  return (
    existing.orderId.equals(input.orderId) &&
    existing.kind === input.kind &&
    existing.cents === input.cents &&
    existing.method === input.method &&
    existing.receivedAt.getTime() === input.receivedAt.getTime()
  );
}

async function insertPaymentWithLedgerLock({
  db,
  session,
  actor,
  input,
}: {
  db: Db;
  session: ClientSession;
  actor: Actor;
  input: {
    orderId: ObjectId;
    kind: 'receipt' | 'refund';
    cents: number;
    method: PaymentEventDocument['method'];
    receivedAt: Date;
    idempotencyKey: string;
    note?: string;
    reason?: string;
    reversesId?: ObjectId;
  };
}) {
  const events = await paymentEvents(db);
  const existing = await events.findOne({ idempotencyKey: input.idempotencyKey }, { session });
  if (existing) {
    if (!samePaymentOperation(existing, input))
      throw conflict('Payment idempotency key was already used with different details');
    return { payment: existing, replayed: true as const };
  }

  const orders = db.collection<OrderDocument>('orders');
  const order = await orders.findOne({ _id: input.orderId }, { session });
  if (!order) throw notFound('Order not found');
  if (order.state === 'canceled') throw conflict('Cannot record payment on a canceled order');

  const netCollected = await netPaymentsInTransaction(db, input.orderId, session);
  const total = orderTotalCents(order);
  if (input.kind === 'receipt' && input.cents > total - netCollected) {
    throw conflict('Payment would exceed the outstanding order balance');
  }
  if (input.kind === 'refund' && input.cents > netCollected) {
    throw conflict('Refund cannot exceed net collected receipts');
  }

  const lock = await orders.updateOne(
    { _id: input.orderId, paymentLedgerVersion: order.paymentLedgerVersion },
    { $inc: { paymentLedgerVersion: 1 }, $set: { updatedAt: new Date(), updatedBy: actor.id } },
    { session },
  );
  if (lock.matchedCount === 0)
    throw conflict('Payment conflicted with another payment. Retry after refreshing.');

  const now = new Date();
  const payment: Omit<PaymentEventDocument, '_id'> = {
    idempotencyKey: input.idempotencyKey,
    orderId: input.orderId,
    kind: input.kind,
    cents: input.cents,
    method: input.method,
    receivedAt: input.receivedAt,
    recordedBy: actor.id,
    note: input.note,
    reason: input.reason,
    reversesId: input.reversesId,
    createdAt: now,
  };
  const inserted = await events.insertOne(payment as PaymentEventDocument, { session });
  await writeAudit(
    db,
    actor,
    {
      action: input.kind === 'receipt' ? 'payment.record' : 'payment.refund',
      entityType: 'paymentEvent',
      entityId: inserted.insertedId.toString(),
      changedFields: ['kind', 'cents', 'method', 'receivedAt'],
    },
    session,
  );
  return { payment: { ...payment, _id: inserted.insertedId }, replayed: false as const };
}

async function runPaymentTransaction(
  actor: Actor,
  input: {
    orderId: ObjectId;
    kind: 'receipt' | 'refund';
    cents: number;
    method: PaymentEventDocument['method'];
    receivedAt: Date;
    idempotencyKey: string;
    note?: string;
    reason?: string;
    reversesId?: ObjectId;
  },
) {
  const client = await getMongoClientPromise();
  const db = await getDb();
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const session = client.startSession();
    try {
      let result: Awaited<ReturnType<typeof insertPaymentWithLedgerLock>> | undefined;
      await session.withTransaction(
        async () => {
          result = await insertPaymentWithLedgerLock({ db, session, actor, input });
        },
        { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
      );
      if (!result) throw new Error('Payment transaction did not produce a result');
      return result;
    } catch (error) {
      lastError = error;
      const mongoError = error as { code?: number; errorLabels?: string[]; message?: string };
      if (mongoError.code === 11000) {
        const existing = await (
          await paymentEvents(db)
        ).findOne({ idempotencyKey: input.idempotencyKey });
        if (existing && samePaymentOperation(existing, input))
          return { payment: existing, replayed: true as const };
        throw conflict('Payment idempotency key was already used with different details');
      }
      const retryable =
        mongoError.errorLabels?.includes('TransientTransactionError') ||
        mongoError.errorLabels?.includes('UnknownTransactionCommitResult') ||
        mongoError.message?.includes('Write conflict');
      if (!retryable || attempt === 2) throw error;
    } finally {
      await session.endSession();
    }
  }
  throw lastError;
}

export async function recordPayment(actor: Actor, rawInput: unknown) {
  assertActorRole(actor, ['owner', 'operator', 'driver']);
  const input = paymentInputSchema.parse(rawInput);
  return runPaymentTransaction(actor, {
    orderId: new ObjectId(input.orderId),
    kind: 'receipt',
    cents: input.amountCents,
    method: input.method,
    receivedAt: input.receivedAt ? new Date(input.receivedAt) : new Date(),
    idempotencyKey: input.idempotencyKey,
    note: input.note,
  });
}

export async function recordRefund(actor: Actor, rawInput: unknown) {
  assertActorRole(actor, ['owner']);
  const input = refundInputSchema.parse(rawInput);
  return runPaymentTransaction(actor, {
    orderId: new ObjectId(input.orderId),
    kind: 'refund',
    cents: input.amountCents,
    method: input.method,
    receivedAt: new Date(),
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    reversesId: input.reversesId ? new ObjectId(input.reversesId) : undefined,
  });
}

export async function listPaymentsForOrders(orderIds: ObjectId[]) {
  if (!orderIds.length) return [];
  return (await getDb())
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ orderId: { $in: orderIds } })
    .sort({ receivedAt: 1 })
    .toArray();
}

export async function listPaymentsForOrder(orderId: ObjectId) {
  return listPaymentsForOrders([orderId]);
}
