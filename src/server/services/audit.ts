import { ObjectId, type ClientSession, type Db } from 'mongodb';

import type { Actor } from '@/server/auth/session';
import type { AuditEventDocument } from '@/server/db/types';

export async function writeAudit(
  db: Db,
  actor: Actor,
  entry: {
    action: string;
    entityType: AuditEventDocument['entityType'];
    entityId: string;
    changedFields: string[];
    requestId?: string;
  },
  session?: ClientSession,
) {
  await db.collection<AuditEventDocument>('auditEvents').insertOne(
    {
      _id: new ObjectId(),
      actorId: actor.id,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      timestamp: new Date(),
      changedFields: entry.changedFields,
      requestId: entry.requestId,
    },
    { session },
  );
}
