import 'server-only';

import { ObjectId } from 'mongodb';

import type { Session } from '@/server/session';
import { getDb } from '@/server/db/mongo';
import type { KitchenState, OrderDocument } from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound, ServiceError } from '@/server/services/errors';
import { objectIdSchema } from '@/server/services/validation';

const STATES: readonly KitchenState[] = ['pending', 'prepared', 'packed'];

function rank(state: KitchenState) {
  return STATES.indexOf(state);
}

export async function setKitchenUnitState(
  actor: Session,
  orderIdInput: unknown,
  itemIdInput: unknown,
  targetInput: unknown,
) {
  const orderId = objectIdSchema.parse(orderIdInput);
  const itemId = typeof itemIdInput === 'string' ? itemIdInput : '';
  const target = targetInput as KitchenState;
  if (!itemId) throw new ServiceError('Order item is required', 'validation');
  if (!STATES.includes(target)) throw new ServiceError('Invalid kitchen state', 'validation');

  const db = await getDb();
  const orders = db.collection<OrderDocument>('orders');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const order = await orders.findOne({ _id: new ObjectId(orderId) });
    if (!order) throw notFound('Order not found');
    if (order.deletedAt) throw conflict('Cannot change kitchen state on a deleted order');
    if (order.state === 'canceled')
      throw conflict('Cannot change kitchen state on a canceled order');
    const item = order.items.find((candidate) => candidate.itemId === itemId);
    if (!item) throw notFound('Order item not found');
    if (item.kitchenState === target) return;

    const now = new Date();
    const updated = { ...item, kitchenState: target };
    if (rank(target) >= rank('prepared')) {
      updated.preparedAt = item.preparedAt ?? now;
      updated.preparedBy = item.preparedBy ?? actor.device;
    } else {
      delete updated.preparedAt;
      delete updated.preparedBy;
    }
    if (rank(target) >= rank('packed')) {
      updated.packedAt = item.packedAt ?? now;
      updated.packedBy = item.packedBy ?? actor.device;
      updated.preparedAt = updated.preparedAt ?? now;
      updated.preparedBy = updated.preparedBy ?? actor.device;
    } else {
      delete updated.packedAt;
      delete updated.packedBy;
    }

    const items = order.items.map((candidate) =>
      candidate.itemId === itemId ? updated : candidate,
    );
    const result = await orders.updateOne(
      { _id: order._id, version: order.version },
      { $set: { items, updatedAt: now, updatedBy: actor.device }, $inc: { version: 1 } },
    );
    if (result.matchedCount === 0) continue;
    await writeAudit(db, actor, {
      action: 'order.kitchen-state',
      entityType: 'order',
      entityId: orderId,
      changedFields: ['items'],
    });
    return;
  }
  throw conflict('Kitchen update conflicted with another change. Refresh and retry.');
}
