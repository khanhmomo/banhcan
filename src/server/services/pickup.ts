import 'server-only';

import { ObjectId } from 'mongodb';
import { z } from 'zod';

import type { Session } from '@/server/session';
import { getDb, getMongoClientPromise } from '@/server/db/mongo';
import type { OrderDocument, PaymentEventDocument } from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound, ServiceError } from '@/server/services/errors';
import { insertPaymentWithLedgerLock, netPaymentCents, orderTotalCents } from '@/server/services/payments';
import { objectIdSchema } from '@/server/services/validation';

const completePickupInputSchema = z.object({
  orderId: objectIdSchema,
  outcome: z.enum(['picked_up_paid', 'picked_up_unpaid']),
  paymentMethod: z.enum(['cash', 'zelle']).optional(),
  tipCents: z.number().int().min(0).max(100000).optional(),
  tipMethod: z.enum(['cash', 'zelle']).optional(),
  expectedVersion: z.number().int().min(1),
  idempotencyKey: z.string().trim().min(8).max(120),
});

/**
 * Complete a customer pickup without any delivery trip. Mirrors the delivery
 * completion payment semantics exactly: 'picked_up_paid' collects the full
 * outstanding balance with the chosen method (no payment when already fully
 * paid); 'picked_up_unpaid' hands over the food while the balance stays open
 * for later collection. Fulfillment, payment, and optional tip are recorded
 * atomically; replays of the same idempotency key are recognized, and the
 * versioned state transition rejects concurrent duplicate completion.
 */
export async function completePickupOrder(actor: Session, rawInput: unknown) {
  const input = completePickupInputSchema.parse(rawInput);
  const client = await getMongoClientPromise();
  const db = await getDb();
  const orders = db.collection<OrderDocument>('orders');

  const orderId = new ObjectId(input.orderId);
  const existing = await orders.findOne({ _id: orderId });
  if (!existing) throw notFound('Order not found');

  // Idempotent replay: the same logical completion already fulfilled this order.
  if (existing.state === 'picked_up' && existing.pickupIdempotencyKey === input.idempotencyKey) {
    return { replayed: true as const };
  }

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const order = await orders.findOne({ _id: orderId }, { session });
      if (!order) throw notFound('Order not found');
      if (order.deletedAt) throw conflict('Cannot complete pickup on a deleted order');
      if (order.fulfillment !== 'pickup') {
        throw conflict('Only pickup orders can be completed as customer pickups');
      }
      if (order.state === 'picked_up' || order.state === 'delivered') {
        throw conflict('This order is already fulfilled. Refresh to see the latest state.');
      }
      if (order.state !== 'open') {
        throw conflict('This order can no longer be completed as a pickup.');
      }
      if (!order.items.length || !order.items.every((item) => item.kitchenState === 'packed')) {
        throw conflict('Packaging must be complete before handing the order to the customer');
      }

      if (input.outcome === 'picked_up_paid') {
        const events = await db
          .collection<PaymentEventDocument>('paymentEvents')
          .find({ orderId: order._id }, { session })
          .toArray();
        const balance = orderTotalCents(order) - netPaymentCents(events);
        if (balance > 0) {
          if (!input.paymentMethod) {
            throw new ServiceError(
              'Chọn hình thức thanh toán để xác nhận đã thu tiền.',
              'validation',
            );
          }
          await insertPaymentWithLedgerLock({
            db,
            session,
            actor,
            input: {
              orderId: order._id,
              kind: 'receipt',
              cents: balance,
              method: input.paymentMethod,
              receivedAt: now,
              idempotencyKey: `${input.idempotencyKey}-payment`,
            },
          });
        }
      }

      if (input.tipCents && input.tipCents > 0) {
        const method = input.tipMethod ?? input.paymentMethod;
        if (!method) {
          throw new ServiceError('Chọn hình thức thu tiền tip.', 'validation');
        }
        await insertPaymentWithLedgerLock({
          db,
          session,
          actor,
          input: {
            orderId: order._id,
            kind: 'tip',
            cents: input.tipCents,
            method,
            receivedAt: now,
            idempotencyKey: `${input.idempotencyKey}-tip`,
          },
        });
      }

      const update = await orders.updateOne(
        { _id: order._id, state: 'open', version: input.expectedVersion },
        {
          $set: {
            state: 'picked_up' as const,
            fulfilledAt: now,
            pickupIdempotencyKey: input.idempotencyKey,
            updatedAt: now,
            updatedBy: actor.device,
          },
          $inc: { version: 1 },
        },
        { session },
      );
      if (update.matchedCount === 0) {
        throw conflict('Order was changed by someone else. Refresh before completing.');
      }
      await writeAudit(
        db,
        actor,
        {
          action: 'order.completePickup',
          entityType: 'order',
          entityId: input.orderId,
          changedFields: ['state', 'fulfilledAt'],
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }
  return { replayed: false as const };
}
