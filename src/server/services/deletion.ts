import 'server-only';

import { ObjectId, type Db } from 'mongodb';

import { z } from 'zod';

import type { Session } from '@/server/session';
import { getDb, getMongoClientPromise } from '@/server/db/mongo';
import type { OrderDocument, PaymentEventDocument, TripDocument } from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound } from '@/server/services/errors';
import { netPaymentCents, orderTotalCents } from '@/server/services/payments';
import { objectIdSchema } from '@/server/services/validation';

const orderIdsSchema = z.array(objectIdSchema).min(1).max(500);

function ordersCollection(db: Db) {
  return db.collection<OrderDocument>('orders');
}

function tripsCollection(db: Db) {
  return db.collection<TripDocument>('trips');
}

/** Parse and deduplicate a list of order ids. */
function parseOrderIds(raw: unknown): ObjectId[] {
  const ids = orderIdsSchema.parse(raw);
  return [...new Set(ids)].map((id) => new ObjectId(id));
}

async function loadPaymentsByOrder(db: Db, orderIds: ObjectId[]) {
  const events = await db
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ orderId: { $in: orderIds } })
    .toArray();
  const byOrder = new Map<string, PaymentEventDocument[]>();
  for (const event of events) {
    const key = event.orderId.toString();
    byOrder.set(key, [...(byOrder.get(key) ?? []), event]);
  }
  return byOrder;
}

export type DeletePreviewRow = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  businessDate: string;
  totalCents: number;
  netPaidCents: number;
  alreadyDeleted: boolean;
  /** Live trip this order is currently part of — deleting the order safely
   * removes it from the trip in the same transaction. Informational only:
   * deletion is never blocked. */
  activeTripId?: string;
  activeTripNumber?: string;
};

export type DeletePreview = {
  rows: DeletePreviewRow[];
  deletableCount: number;
  totalCents: number;
  netPaidCents: number;
  outstandingCents: number;
};

/**
 * Preview the effect of deleting a set of orders: per-order financial impact.
 * Orders in a live trip are flagged for information — deletion safely
 * resolves the trip association, it is never blocked.
 */
export async function previewDeleteOrders(rawIds: unknown): Promise<DeletePreview> {
  const ids = parseOrderIds(rawIds);
  const db = await getDb();
  const orders = await ordersCollection(db)
    .find({ _id: { $in: ids } })
    .toArray();
  const paymentsByOrder = await loadPaymentsByOrder(
    db,
    orders.map((order) => order._id),
  );

  const tripIds = [
    ...new Set(
      orders
        .map((order) => order.tripId)
        .filter((id): id is ObjectId => Boolean(id))
        .map((id) => id.toString()),
    ),
  ];
  const trips = tripIds.length
    ? await tripsCollection(db)
        .find({ _id: { $in: tripIds.map((id) => new ObjectId(id)) } })
        .toArray()
    : [];
  const tripById = new Map(trips.map((trip) => [trip._id.toString(), trip]));

  const rows: DeletePreviewRow[] = orders.map((order) => {
    const net = netPaymentCents(paymentsByOrder.get(order._id.toString()) ?? []);
    const total = orderTotalCents(order);
    const trip = order.tripId ? tripById.get(order.tripId.toString()) : undefined;
    const inLiveTrip =
      trip && (trip.status === 'active' || trip.status === 'returning') && !trip.deletedAt;
    return {
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      customerName: order.customerSnapshot.displayName,
      businessDate: order.businessDate,
      totalCents: total,
      netPaidCents: net,
      alreadyDeleted: Boolean(order.deletedAt),
      activeTripId: inLiveTrip ? trip._id.toString() : undefined,
      activeTripNumber: inLiveTrip ? (trip.tripNumber as string) : undefined,
    };
  });

  const deletable = rows.filter((row) => !row.alreadyDeleted);
  return {
    rows,
    deletableCount: deletable.length,
    totalCents: deletable.reduce((sum, row) => sum + row.totalCents, 0),
    netPaidCents: deletable.reduce((sum, row) => sum + row.netPaidCents, 0),
    outstandingCents: deletable.reduce(
      (sum, row) => sum + Math.max(row.totalCents - row.netPaidCents, 0),
      0,
    ),
  };
}

/**
 * Recoverably soft-delete orders. Any order can be deleted. If an order
 * belongs to a live (active/returning) trip with an unresolved stop, the
 * stop is safely canceled inside the same transaction — the trip continues
 * with its remaining stops, completed deliveries and payments are untouched.
 * Idempotent: already-deleted orders are no-ops. Financial records (payment
 * events) and audit history are preserved untouched — deleting an order
 * never records or implies a refund.
 */
export async function deleteOrders(actor: Session, rawIds: unknown) {
  const ids = parseOrderIds(rawIds);
  const client = await getMongoClientPromise();
  const db = await getDb();

  const existing = await ordersCollection(db)
    .find({ _id: { $in: ids } })
    .toArray();
  if (existing.length !== ids.length) throw notFound('Some orders were not found');

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      for (const order of existing) {
        if (order.deletedAt) continue; // idempotent no-op

        // Safely resolve a live-trip association before deletion.
        let stopCanceled = false;
        if (order.tripId) {
          const trip = await tripsCollection(db).findOne({ _id: order.tripId }, { session });
          if (
            trip &&
            !trip.deletedAt &&
            (trip.status === 'active' || trip.status === 'returning')
          ) {
            const stop = trip.stops.find((candidate) =>
              candidate.orders.some(
                (entry) => entry.orderId.toString() === order._id.toString() && entry.status === 'pending',
              ),
            );
            if (stop) {
              stopCanceled = true;
              const stops = trip.stops.map((candidate) =>
                candidate.stopId === stop.stopId
                  ? {
                      ...candidate,
                      orders: candidate.orders.map((entry) =>
                        entry.orderId.toString() === order._id.toString() &&
                        entry.status === 'pending'
                          ? {
                              ...entry,
                              status: 'canceled' as const,
                              completedAt: now,
                              exceptionType: 'orderDeleted' as const,
                              exceptionReason: 'Đơn hàng đã bị xóa',
                            }
                          : entry,
                      ),
                    }
                  : candidate,
              );
              const unresolved = stops.flatMap((candidate) => candidate.orders).filter(
                (entry) => entry.status === 'pending',
              ).length;
              await tripsCollection(db).updateOne(
                { _id: trip._id, version: trip.version },
                {
                  $set: {
                    stops,
                    updatedAt: now,
                    ...(unresolved === 0 && trip.status === 'active'
                      ? { status: 'returning' as const, returnedAt: now }
                      : {}),
                  },
                  $inc: { version: 1 },
                },
                { session },
              );
              await writeAudit(
                db,
                actor,
                {
                  action: 'trip.cancelStopOrderDeleted',
                  entityType: 'trip',
                  entityId: trip._id.toString(),
                  changedFields: ['stops'],
                },
                session,
              );
            }
          }
        }

        await ordersCollection(db).updateOne(
          { _id: order._id, deletedAt: { $exists: false } },
          {
            $set: {
              deletedAt: now,
              deletedBy: actor.device,
              updatedAt: now,
              // When the trip stop was canceled, release the order itself so
              // a future restoration returns a clean open order — never a
              // broken assignment to a stop that no longer exists.
              ...(stopCanceled ? { state: 'open' as const } : {}),
            },
            ...(stopCanceled ? { $unset: { tripId: '' } } : {}),
            $inc: { version: 1 },
          },
          { session },
        );
        await writeAudit(
          db,
          actor,
          {
            action: 'order.delete',
            entityType: 'order',
            entityId: order._id.toString(),
            changedFields: order.tripId ? ['deletedAt', 'tripAssociationResolved'] : ['deletedAt'],
          },
          session,
        );
      }
    });
  } finally {
    await session.endSession();
  }
  return { deletedCount: existing.filter((order) => !order.deletedAt).length };
}

/**
 * Restore soft-deleted orders. Payment events were never removed, so the
 * order's financial history and reporting contributions return exactly as
 * they were — no duplication is possible. Idempotent.
 */
export async function restoreOrders(actor: Session, rawIds: unknown) {
  const ids = parseOrderIds(rawIds);
  const client = await getMongoClientPromise();
  const db = await getDb();

  const existing = await ordersCollection(db)
    .find({ _id: { $in: ids } })
    .toArray();
  if (existing.length !== ids.length) throw notFound('Some orders were not found');

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      for (const order of existing) {
        if (!order.deletedAt) continue; // idempotent no-op
        await ordersCollection(db).updateOne(
          { _id: order._id, deletedAt: { $exists: true } },
          {
            $unset: { deletedAt: '', deletedBy: '' },
            $set: { updatedAt: now },
            $inc: { version: 1 },
          },
          { session },
        );
        await writeAudit(
          db,
          actor,
          {
            action: 'order.restore',
            entityType: 'order',
            entityId: order._id.toString(),
            changedFields: ['deletedAt'],
          },
          session,
        );
      }
    });
  } finally {
    await session.endSession();
  }
  return { restoredCount: existing.filter((order) => order.deletedAt).length };
}

/**
 * Permanently destroy soft-deleted orders. Only orders already in the trash
 * can be permanently deleted. Payment events and audit history are retained
 * in their original collections for legitimate accounting purposes — they no
 * longer join to any order, so they cannot re-enter operational reports.
 */
export async function permanentDeleteOrders(actor: Session, rawIds: unknown) {
  const ids = parseOrderIds(rawIds);
  const client = await getMongoClientPromise();
  const db = await getDb();

  const existing = await ordersCollection(db)
    .find({ _id: { $in: ids } })
    .toArray();
  if (existing.length !== ids.length) throw notFound('Some orders were not found');
  const notInTrash = existing.filter((order) => !order.deletedAt);
  if (notInTrash.length > 0) {
    throw conflict('Only orders already in the trash can be permanently deleted');
  }

  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      for (const order of existing) {
        await ordersCollection(db).deleteOne({ _id: order._id }, { session });
        await writeAudit(
          db,
          actor,
          {
            action: 'order.permanentDelete',
            entityType: 'order',
            entityId: order._id.toString(),
            changedFields: [],
          },
          session,
        );
      }
    });
  } finally {
    await session.endSession();
  }
  return { deletedCount: existing.length };
}

/** Trash contents: soft-deleted orders with their financial summary. */
export async function listDeletedOrders(limit = 200) {
  const db = await getDb();
  const orders = await ordersCollection(db)
    .find({ deletedAt: { $exists: true } })
    .sort({ deletedAt: -1 })
    .limit(Math.min(limit, 500))
    .toArray();
  const paymentsByOrder = await loadPaymentsByOrder(
    db,
    orders.map((order) => order._id),
  );
  return orders.map((order) => {
    const events = paymentsByOrder.get(order._id.toString()) ?? [];
    return {
      order,
      netPaidCents: netPaymentCents(events),
      totalCents: orderTotalCents(order),
    };
  });
}

/**
 * Full data backup: every collection exported as JSON. Includes soft-deleted
 * orders, payment events, and audit history — a backup must be complete.
 */
export async function exportBackup() {
  const db = await getDb();
  const collections = [
    'customers',
    'products',
    'orders',
    'paymentEvents',
    'locations',
    'trips',
    'auditEvents',
    'counters',
  ] as const;
  const data: Record<string, unknown[]> = {};
  for (const name of collections) {
    data[name] = await db.collection(name).find({}).toArray();
  }
  return {
    exportedAt: new Date().toISOString(),
    database: db.databaseName,
    collections: data,
  };
}
