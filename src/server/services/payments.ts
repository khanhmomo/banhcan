import 'server-only';

import { lineTotalCents } from '@/lib/menu';

import { ObjectId, type ClientSession, type Db } from 'mongodb';

import type { Session } from '@/server/session';
import { getDb, getMongoClientPromise } from '@/server/db/mongo';
import type { OrderDocument, PaymentEventDocument } from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound } from '@/server/services/errors';
import { correctTipInputSchema, paymentInputSchema, refundInputSchema, tipInputSchema } from '@/server/services/validation';

export function orderTotalCents(
  order: Pick<OrderDocument, 'items' | 'feeCents' | 'discountCents'>,
) {
  const subtotal = order.items.reduce((sum, item) => sum + lineTotalCents(item), 0);
  const total = subtotal + order.feeCents - order.discountCents;
  if (!Number.isSafeInteger(total) || total < 0)
    throw conflict('Discount cannot exceed subtotal plus delivery fee');
  return total;
}

export function netPaymentCents(events: Pick<PaymentEventDocument, 'kind' | 'cents'>[]) {
  return events.reduce((sum, event) => {
    if (event.kind === 'receipt') return sum + event.cents;
    if (event.kind === 'refund') return sum - event.cents;
    return sum;
  }, 0);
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

// Two submissions carrying the same idempotency key are the same logical operation.
// receivedAt is intentionally excluded: server-generated timestamps necessarily differ
// across retried/concurrent duplicates of one logical payment.
function samePaymentOperation(
  existing: PaymentEventDocument,
  input: {
    orderId: ObjectId;
    kind: 'receipt' | 'refund' | 'tip' | 'tip_reversal';
    cents: number;
    method: string;
    receivedAt: Date;
  },
) {
  return (
    existing.orderId.equals(input.orderId) &&
    existing.kind === input.kind &&
    existing.cents === input.cents &&
    existing.method === input.method
  );
}

export async function insertPaymentWithLedgerLock({
  db,
  session,
  actor,
  input,
}: {
  db: Db;
  session: ClientSession;
  actor: Session;
  input: {
    orderId: ObjectId;
    kind: 'receipt' | 'refund' | 'tip' | 'tip_reversal';
    cents: number;
    method: PaymentEventDocument['method'];
    receivedAt: Date;
    idempotencyKey: string;
    note?: string;
    reason?: string;
    reversesId?: ObjectId;
    tripId?: ObjectId;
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
  if (order.deletedAt) throw conflict('Cannot record payment on a deleted order');
  if (order.state === 'canceled') throw conflict('Cannot record payment on a canceled order');

  const netCollected = await netPaymentsInTransaction(db, input.orderId, session);
  const total = orderTotalCents(order);
  // Tips never interact with the order balance: a tip is money on top of the
  // order, never a payment toward what is owed.
  if (input.kind === 'receipt' && input.cents > total - netCollected) {
    throw conflict('Payment would exceed the outstanding order balance');
  }
  if (input.kind === 'tip_reversal') {
    if (!input.reversesId) throw conflict('A tip correction must reference the original tip');
    const originalTip = await events.findOne({ _id: input.reversesId }, { session });
    if (!originalTip || originalTip.kind !== 'tip' || !originalTip.orderId.equals(input.orderId)) {
      throw conflict('Original tip not found for this order');
    }
    if (input.cents !== originalTip.cents) {
      throw conflict('A tip correction must reverse the exact original amount');
    }
    const priorReversal = await events.findOne(
      { reversesId: input.reversesId, kind: 'tip_reversal' },
      { session },
    );
    if (priorReversal) throw conflict('This tip has already been corrected');
  }
  if (input.kind === 'refund') {
    if (input.cents > netCollected) {
      throw conflict('Refund cannot exceed net collected receipts');
    }
    if (input.reversesId) {
      const original = await events.findOne({ _id: input.reversesId }, { session });
      if (!original || original.kind !== 'receipt' || !original.orderId.equals(input.orderId)) {
        throw conflict('Original payment not found for this order');
      }
      const prior = await events
        .aggregate<{ _id: null; cents: number }>(
          [
            { $match: { reversesId: input.reversesId, kind: 'refund' } },
            { $group: { _id: null, cents: { $sum: '$cents' } } },
          ],
          { session },
        )
        .toArray();
      const refundable = original.cents - (prior[0]?.cents ?? 0);
      if (input.cents > refundable) {
        throw conflict('Refund exceeds the refundable amount for this payment');
      }
    }
  }

  const lock = await orders.updateOne(
    { _id: input.orderId, paymentLedgerVersion: order.paymentLedgerVersion },
    { $inc: { paymentLedgerVersion: 1 }, $set: { updatedAt: new Date(), updatedBy: actor.device } },
    { session },
  );
  if (lock.matchedCount === 0)
    throw conflict('Payment conflicted with another payment. Retry after refreshing.');

  const now = new Date();
  const payment: Omit<PaymentEventDocument, '_id'> = {
    idempotencyKey: input.idempotencyKey,
    orderId: input.orderId,
    tripId: input.tripId,
    kind: input.kind,
    cents: input.cents,
    method: input.method,
    receivedAt: input.receivedAt,
    recordedBy: actor.device,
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
      action:
        input.kind === 'receipt'
          ? 'payment.record'
          : input.kind === 'refund'
            ? 'payment.refund'
            : input.kind === 'tip'
              ? 'tip.record'
              : 'tip.correct',
      entityType: 'paymentEvent',
      entityId: inserted.insertedId.toString(),
      changedFields: ['kind', 'cents', 'method', 'receivedAt'],
    },
    session,
  );
  return { payment: { ...payment, _id: inserted.insertedId }, replayed: false as const };
}

async function runPaymentTransaction(
  actor: Session,
  input: {
    orderId: ObjectId;
    kind: 'receipt' | 'refund' | 'tip' | 'tip_reversal';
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

export async function recordPayment(actor: Session, rawInput: unknown) {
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

export async function recordRefund(actor: Session, rawInput: unknown) {
  const input = refundInputSchema.parse(rawInput);
  const reversesId = new ObjectId(input.reversesId);
  const orderId = new ObjectId(input.orderId);

  const db = await getDb();
  const events = db.collection<PaymentEventDocument>('paymentEvents');
  const original = await events.findOne({ _id: reversesId });
  if (!original || original.kind !== 'receipt' || !original.orderId.equals(orderId)) {
    throw notFound('Original payment not found for this order');
  }
  const priorRefunds = await events
    .aggregate<{ _id: null; cents: number }>([
      { $match: { reversesId, kind: 'refund' } },
      { $group: { _id: null, cents: { $sum: '$cents' } } },
    ])
    .toArray();
  const alreadyRefunded = priorRefunds[0]?.cents ?? 0;
  const refundable = original.cents - alreadyRefunded;
  if (input.amountCents > refundable) {
    throw conflict(
      `Refund exceeds the refundable amount for this payment (${(refundable / 100).toFixed(2)} USD remaining)`,
    );
  }

  return runPaymentTransaction(actor, {
    orderId,
    kind: 'refund',
    cents: input.amountCents,
    method: input.method,
    receivedAt: new Date(),
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    reversesId,
  });
}

export async function recordTip(actor: Session, rawInput: unknown) {
  const input = tipInputSchema.parse(rawInput);
  return runPaymentTransaction(actor, {
    orderId: new ObjectId(input.orderId),
    kind: 'tip',
    cents: input.amountCents,
    method: input.method,
    receivedAt: new Date(),
    idempotencyKey: input.idempotencyKey,
    note: input.note,
  });
}

/**
 * Correct an incorrectly recorded tip: append a reversal event referencing
 * the original. The ledger stays append-only — nothing is edited or deleted,
 * and the corrected tip can simply be re-recorded with the right amount.
 */
export async function correctTip(actor: Session, rawInput: unknown) {
  const input = correctTipInputSchema.parse(rawInput);
  const tipId = new ObjectId(input.tipId);
  const db = await getDb();
  const original = await db
    .collection<PaymentEventDocument>('paymentEvents')
    .findOne({ _id: tipId });
  if (!original || original.kind !== 'tip') throw notFound('Original tip not found');
  return runPaymentTransaction(actor, {
    orderId: original.orderId,
    kind: 'tip_reversal',
    cents: original.cents,
    method: original.method,
    receivedAt: new Date(),
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    reversesId: tipId,
  });
}

/** Net tips for a set of payment events — reversals cancel their original. */
export function netTipCents(events: Pick<PaymentEventDocument, 'kind' | 'cents'>[]) {
  return events.reduce(
    (sum, event) =>
      sum + (event.kind === 'tip' ? event.cents : event.kind === 'tip_reversal' ? -event.cents : 0),
    0,
  );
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
