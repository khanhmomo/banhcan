import 'server-only';

import { z } from 'zod';

import type { Session } from '@/server/session';
import { getDb } from '@/server/db/mongo';
import type { DeliveryOriginSetting } from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { ServiceError } from '@/server/services/errors';
import { resolveLocationText } from '@/server/services/locations';

const originInputSchema = z.object({
  text: z.string().trim().min(1, 'Enter an address or Google Maps link').max(500),
});

const ORIGIN_KEY = 'deliveryOrigin';

export async function getDeliveryOrigin(): Promise<DeliveryOriginSetting | null> {
  const db = await getDb();
  return db.collection<DeliveryOriginSetting>('settings').findOne({ _id: ORIGIN_KEY });
}

/**
 * Configure the delivery origin ("Điểm xuất phát"). Accepts a street address
 * or Google Maps link and runs it through the same resolution pipeline as
 * order locations. Never hardcoded — the family sets this once.
 */
export async function setDeliveryOrigin(actor: Session, rawInput: unknown) {
  const input = originInputSchema.parse(rawInput);
  const db = await getDb();
  const { snapshot } = await resolveLocationText(db, input.text);
  if (snapshot.resolution === 'unresolved') {
    throw new ServiceError(
      'This text is not a recognizable address. Paste a Google Maps link or enter a street address.',
      'validation',
    );
  }
  const now = new Date();
  const doc: DeliveryOriginSetting = {
    _id: ORIGIN_KEY,
    text: input.text,
    formattedAddress: snapshot.formattedAddress,
    googleMapsUrl: snapshot.googleMapsUrl,
    placeId: snapshot.placeId,
    lat: snapshot.lat,
    lng: snapshot.lng,
    updatedAt: now,
    updatedBy: actor.device,
  };
  await db
    .collection<DeliveryOriginSetting>('settings')
    .updateOne({ _id: ORIGIN_KEY }, { $set: doc }, { upsert: true });
  await writeAudit(db, actor, {
    action: 'settings.setDeliveryOrigin',
    entityType: 'settings',
    entityId: ORIGIN_KEY,
    changedFields: ['text', 'formattedAddress', 'lat', 'lng', 'placeId'],
  });
  // Surfaced so the UI can warn when the address saved but could not be
  // verified — an unverified origin blocks routing until it is fixed.
  const routable = Boolean(
    (doc.lat !== undefined && doc.lng !== undefined) || doc.placeId || doc.formattedAddress,
  );
  return { verified: snapshot.verified === true && routable, formattedAddress: doc.formattedAddress };
}
