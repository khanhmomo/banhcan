import 'server-only';

import { ObjectId, type Db } from 'mongodb';

import { z } from 'zod';

import type { Session } from '@/server/session';
import { getDb, getMongoClientPromise } from '@/server/db/mongo';
import type { OrderDocument, PaymentEventDocument } from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound } from '@/server/services/errors';
import { netPaymentCents, orderTotalCents } from '@/server/services/payments';
import { objectIdSchema } from '@/server/services/validation';

const orderIdsSchema = z.array(objectIdSchema).min(1).max(500);

function ordersCollection(db: Db) {
  return db.collection<OrderDocument>('orders');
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
  blocked: boolean;
  blockReason?: string;
};

export type DeletePreview = {
  rows: DeletePreviewRow[];
  deletableCount: number;
  blockedCount: number;
  totalCents: number;
  netPaidCents: number;
  outstandingCents: number;
};

/**
 * Preview the effect of deleting a set of orders: per-order financial impact
 * and any orders that cannot be deleted safely (e.g. assigned to a trip).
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

  const rows: DeletePreviewRow[] = orders.map((order) => {
    const net = netPaymentCents(paymentsByOrder.get(order._id.toString()) ?? []);
    const total = orderTotalCents(order);
    const inTrip = order.state === 'assigned' || Boolean(order.tripId);
    return {
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      customerName: order.customerSnapshot.displayName,
      businessDate: order.businessDate,
      totalCents: total,
      netPaidCents: net,
      alreadyDeleted: Boolean(order.deletedAt),
      blocked: inTrip,
      blockReason: inTrip ? 'Order is assigned to a delivery trip' : undefined,
    };
  });

  const deletable = rows.filter((row) => !row.blocked && !row.alreadyDeleted);
  return {
    rows,
    deletableCount: deletable.length,
    blockedCount: rows.filter((row) => row.blocked).length,
    totalCents: deletable.reduce((sum, row) => sum + row.totalCents, 0),
    netPaidCents: deletable.reduce((sum, row) => sum + row.netPaidCents, 0),
    outstandingCents: deletable.reduce(
      (sum, row) => sum + Math.max(row.totalCents - row.netPaidCents, 0),
      0,
    ),
  };
}

/**
 * Recoverably soft-delete orders. Idempotent: already-deleted orders are
 * no-ops. Orders assigned to a delivery trip are never deleted. Financial
 * records (payment events) and audit history are preserved untouched —
 * deleting an order never records or implies a refund. Runs in a transaction
 * so either the whole batch is deleted or none is.
 */
export async function deleteOrders(actor: Session, rawIds: unknown) {
  const ids = parseOrderIds(rawIds);
  const client = await getMongoClientPromise();
  const db = await getDb();

  const existing = await ordersCollection(db)
    .find({ _id: { $in: ids } })
    .toArray();
  if (existing.length !== ids.length) throw notFound('Some orders were not found');
  const tripped = existing.filter((order) => order.state === 'assigned' || order.tripId);
  if (tripped.length > 0) {
    throw conflict(
      `Cannot delete orders assigned to a delivery trip: ${tripped
        .map((order) => order.orderNumber)
        .join(', ')}`,
    );
  }

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      for (const order of existing) {
        if (order.deletedAt) continue; // idempotent no-op
        await ordersCollection(db).updateOne(
          { _id: order._id, deletedAt: { $exists: false } },
          {
            $set: { deletedAt: now, deletedBy: actor.device, updatedAt: now },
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
            changedFields: ['deletedAt'],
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

/** Bulk-mark orders as test or real. Idempotent by nature. */
export async function markOrdersTest(actor: Session, rawIds: unknown, isTest: unknown) {
  const ids = parseOrderIds(rawIds);
  if (typeof isTest !== 'boolean') throw conflict('Invalid test flag');
  const db = await getDb();
  const now = new Date();
  const result = await ordersCollection(db).updateMany(
    { _id: { $in: ids }, deletedAt: { $exists: false } },
    isTest
      ? { $set: { isTest: true, updatedAt: now }, $inc: { version: 1 } }
      : { $unset: { isTest: '' }, $set: { updatedAt: now }, $inc: { version: 1 } },
  );
  await writeAudit(db, actor, {
    action: isTest ? 'order.markTest' : 'order.unmarkTest',
    entityType: 'order',
    entityId: ids.map((id) => id.toString()).join(','),
    changedFields: ['isTest'],
  });
  return { modifiedCount: result.modifiedCount };
}

/** Preview the test-data cleanup: which test orders would be moved to trash. */
export async function previewTestCleanup() {
  const db = await getDb();
  const testOrders = await ordersCollection(db)
    .find({ isTest: true, deletedAt: { $exists: false } })
    .sort({ businessDate: -1 })
    .toArray();
  const ids = testOrders.map((order) => order._id.toString());
  if (ids.length === 0) {
    return {
      rows: [] as DeletePreviewRow[],
      deletableCount: 0,
      blockedCount: 0,
      totalCents: 0,
      netPaidCents: 0,
      outstandingCents: 0,
    } satisfies DeletePreview;
  }
  return previewDeleteOrders(ids);
}

/** Move every explicitly test-marked order to the trash. Never touches real orders. */
export async function cleanupTestOrders(actor: Session) {
  const preview = await previewTestCleanup();
  if (preview.deletableCount === 0) return { deletedCount: 0 };
  const ids = preview.rows
    .filter((row) => !row.blocked && !row.alreadyDeleted)
    .map((row) => row.orderId);
  if (ids.length === 0) return { deletedCount: 0 };
  return deleteOrders(actor, ids);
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
