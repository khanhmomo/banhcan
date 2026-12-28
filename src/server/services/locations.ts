import 'server-only';

import { ObjectId, type Collection, type Db, type Filter } from 'mongodb';

import type { Session } from '@/server/session';
import { getDb } from '@/server/db/mongo';
import type { LocationDocument, LocationSnapshot } from '@/server/db/types';
import { normalizeLocationName, looksLikeStreetAddress } from '@/lib/location-text';
import { parseGoogleMapsLink } from '@/lib/maps-link';
import { expandShortMapsLink } from '@/server/services/maps-expansion';
import { conflict, notFound, ServiceError } from '@/server/services/errors';
import { writeAudit } from '@/server/services/audit';
import { objectIdSchema } from '@/server/services/validation';
import { z } from 'zod';

async function locations(): Promise<Collection<LocationDocument>> {
  return (await getDb()).collection<LocationDocument>('locations');
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizedNamesFor(displayName: string, aliases: string[]): string[] {
  const all = [displayName, ...aliases].map((name) => normalizeLocationName(name)).filter(Boolean);
  return [...new Set(all)];
}



export const locationInputSchema = z.object({
  displayName: z.string().trim().min(1).max(160),
  aliases: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  originalText: z.string().trim().max(500).default(''),
  formattedAddress: z.string().trim().max(500).default(''),
  googleMapsUrl: z.string().trim().max(2000).default(''),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  verification: z.enum(['unverified', 'manual', 'verified']).default('unverified'),
  deliveryInstructions: z.string().trim().max(800).default(''),
});

function prepareLocation(input: z.infer<typeof locationInputSchema>) {
  if (input.googleMapsUrl) {
    const parsed = parseGoogleMapsLink(input.googleMapsUrl);
    if (!parsed.valid)
      throw new ServiceError(parsed.reason ?? 'Invalid Google Maps link', 'validation');
  }
  return {
    displayName: input.displayName,
    aliases: input.aliases,
    normalizedNames: normalizedNamesFor(input.displayName, input.aliases),
    originalText: input.originalText || input.displayName,
    formattedAddress: input.formattedAddress || undefined,
    googleMapsUrl: input.googleMapsUrl || undefined,
    lat: input.lat,
    lng: input.lng,
    verification: input.verification,
    deliveryInstructions: input.deliveryInstructions || undefined,
  };
}

async function assertAliasAvailability(
  collection: Collection<LocationDocument>,
  normalizedNames: string[],
  excludeId?: ObjectId,
) {
  if (!normalizedNames.length) return;
  const conflicts = await collection
    .find({
      normalizedNames: { $in: normalizedNames },
      archivedAt: { $exists: false },
      ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    })
    .project({ displayName: 1 })
    .limit(3)
    .toArray();
  if (conflicts.length) {
    throw conflict(
      `Alias conflicts with existing saved location "${conflicts[0].displayName}". Aliases must be unambiguous.`,
    );
  }
}

export async function createLocation(actor: Session, rawInput: unknown) {
  const input = locationInputSchema.parse(rawInput);
  const collection = await locations();
  const prepared = prepareLocation(input);
  await assertAliasAvailability(collection, prepared.normalizedNames);
  const now = new Date();
  const result = await collection.insertOne({
    ...prepared,
    version: 1,
    createdAt: now,
    updatedAt: now,
  } as LocationDocument);
  await writeAudit(await getDb(), actor, {
    action: 'location.create',
    entityType: 'location',
    entityId: result.insertedId.toString(),
    changedFields: ['displayName', 'aliases'],
  });
  return result.insertedId.toString();
}

export async function updateLocation(actor: Session, locationIdInput: unknown, rawInput: unknown) {
  const locationId = objectIdSchema.parse(locationIdInput);
  const input = locationInputSchema
    .extend({ expectedVersion: z.number().int().min(1) })
    .parse(rawInput);
  const collection = await locations();
  const prepared = prepareLocation(input);
  await assertAliasAvailability(collection, prepared.normalizedNames, new ObjectId(locationId));
  const now = new Date();
  const result = await collection.updateOne(
    { _id: new ObjectId(locationId), version: input.expectedVersion },
    { $set: { ...prepared, updatedAt: now }, $inc: { version: 1 } },
  );
  if (result.matchedCount === 0) {
    const exists = await collection.findOne(
      { _id: new ObjectId(locationId) },
      { projection: { _id: 1 } },
    );
    throw exists
      ? conflict('Location was changed by someone else. Refresh before saving.')
      : notFound('Location not found');
  }
  await writeAudit(await getDb(), actor, {
    action: 'location.update',
    entityType: 'location',
    entityId: locationId,
    changedFields: ['displayName', 'aliases', 'verification'],
  });
}

export async function archiveLocation(actor: Session, locationIdInput: unknown) {
  const locationId = objectIdSchema.parse(locationIdInput);
  const collection = await locations();
  const now = new Date();
  const result = await collection.updateOne(
    { _id: new ObjectId(locationId), archivedAt: { $exists: false } },
    { $set: { archivedAt: now, updatedAt: now }, $inc: { version: 1 } },
  );
  if (result.matchedCount === 0) throw notFound('Location not found or already archived');
  await writeAudit(await getDb(), actor, {
    action: 'location.archive',
    entityType: 'location',
    entityId: locationId,
    changedFields: ['archivedAt'],
  });
}

export async function unarchiveLocation(actor: Session, locationIdInput: unknown) {
  const locationId = objectIdSchema.parse(locationIdInput);
  const collection = await locations();
  const now = new Date();
  const result = await collection.updateOne(
    { _id: new ObjectId(locationId), archivedAt: { $exists: true } },
    { $unset: { archivedAt: '' }, $set: { updatedAt: now }, $inc: { version: 1 } },
  );
  if (result.matchedCount === 0) throw notFound('Location not found or not archived');
  await writeAudit(await getDb(), actor, {
    action: 'location.unarchive',
    entityType: 'location',
    entityId: locationId,
    changedFields: ['archivedAt'],
  });
}

export async function getLocation(locationIdInput: unknown) {
  const locationId = objectIdSchema.parse(locationIdInput);
  const location = await (await locations()).findOne({ _id: new ObjectId(locationId) });
  if (!location) throw notFound('Location not found');
  return location;
}

export type LocationSuggestion = {
  id: string;
  displayName: string;
  aliases: string[];
  originalText: string;
  formattedAddress?: string;
  verification: LocationDocument['verification'];
  matchKind: 'exact' | 'partial';
};

/**
 * Accent-insensitive search. Exact normalized name/alias matches come first,
 * then prefix/substring matches as suggestions requiring user confirmation.
 */
export async function searchLocations(query: string, limit = 8): Promise<LocationSuggestion[]> {
  const collection = await locations();
  const normalized = normalizeLocationName(query);
  const activeFilter: Filter<LocationDocument> = { archivedAt: { $exists: false } };
  if (!normalized) {
    const recent = await collection
      .find(activeFilter)
      .sort({ updatedAt: -1 })
      .limit(limit)
      .toArray();
    return recent.map((location) => ({
      id: location._id.toString(),
      displayName: location.displayName,
      aliases: location.aliases,
      originalText: location.originalText,
      formattedAddress: location.formattedAddress,
      verification: location.verification,
      matchKind: 'partial' as const,
    }));
  }
  const escaped = escapeRegExp(normalized);
  const candidates = await collection
    .find({ ...activeFilter, normalizedNames: { $regex: escaped } })
    .limit(limit * 2)
    .toArray();
  const exact: LocationSuggestion[] = [];
  const partial: LocationSuggestion[] = [];
  for (const location of candidates) {
    const isExact = location.normalizedNames.some((name) => name === normalized);
    const entry: LocationSuggestion = {
      id: location._id.toString(),
      displayName: location.displayName,
      aliases: location.aliases,
      originalText: location.originalText,
      formattedAddress: location.formattedAddress,
      verification: location.verification,
      matchKind: isExact ? 'exact' : 'partial',
    };
    (isExact ? exact : partial).push(entry);
  }
  return [...exact, ...partial].slice(0, limit);
}

export async function listLocations(query = '', includeArchived = false, limit = 100) {
  const collection = await locations();
  const normalized = normalizeLocationName(query);
  const filter: Filter<LocationDocument> = {
    ...(includeArchived ? {} : { archivedAt: { $exists: false } }),
    ...(normalized ? { normalizedNames: { $regex: escapeRegExp(normalized) } } : {}),
  };
  return collection.find(filter).sort({ displayName: 1 }).limit(Math.min(limit, 200)).toArray();
}

export type ResolutionResult = {
  snapshot: Omit<LocationSnapshot, 'unit'>;
  matchedLocation?: LocationDocument;
  /** Non-exact matches the user may want to confirm — never auto-applied. */
  suggestions: LocationSuggestion[];
};

/**
 * The resolution pipeline, in priority order:
 * 1. exact normalized Address Book match (unambiguous only)
 * 2. valid Google Maps link
 * 3. likely street address (verification pending provider)
 * 4. unresolved name/landmark/nickname
 */
export async function resolveLocationText(db: Db, rawText: string): Promise<ResolutionResult> {
  const text = rawText.trim().replace(/\s+/g, ' ');
  const collection = db.collection<LocationDocument>('locations');
  const suggestions: LocationSuggestion[] = [];

  if (!text) {
    return {
      snapshot: { text: '', resolution: 'unresolved', verified: false },
      suggestions,
    };
  }

  // 1. Address Book exact match.
  const normalized = normalizeLocationName(text);
  if (normalized) {
    const exactMatches = await collection
      .find({ normalizedNames: normalized, archivedAt: { $exists: false } })
      .limit(2)
      .toArray();
    if (exactMatches.length === 1) {
      const match = exactMatches[0];
      return {
        snapshot: {
          text,
          locationId: match._id,
          resolution: 'saved',
          formattedAddress: match.formattedAddress,
          googleMapsUrl: match.googleMapsUrl,
          placeId: match.placeId,
          lat: match.lat,
          lng: match.lng,
          verified: match.verification !== 'unverified',
          resolvedAt: new Date(),
        },
        matchedLocation: match,
        suggestions,
      };
    }
    // Ambiguous exact matches must never be silently chosen — they fall
    // through as suggestions. (Alias uniqueness makes this rare.)
    const partial = await collection
      .find({
        normalizedNames: { $regex: escapeRegExp(normalized) },
        archivedAt: { $exists: false },
      })
      .limit(5)
      .toArray();
    for (const location of partial) {
      suggestions.push({
        id: location._id.toString(),
        displayName: location.displayName,
        aliases: location.aliases,
        originalText: location.originalText,
        formattedAddress: location.formattedAddress,
        verification: location.verification,
        matchKind: location.normalizedNames.some((name) => name === normalized)
          ? 'exact'
          : 'partial',
      });
    }
  }

  // 2. Google Maps link.
  if (/^https?:\/\//i.test(text)) {
    let parsed = parseGoogleMapsLink(text);
    if (parsed.valid && parsed.kind === 'shortened') {
      // The Google Maps app produces shortened links for every shared pin.
      // Expand the redirect server-side so the destination becomes routable.
      const expanded = await expandShortMapsLink(text);
      if (expanded) parsed = expanded.parsed;
    }
    if (parsed.valid) {
      const hasCoords = parsed.lat !== undefined && parsed.lng !== undefined;
      const routable = hasCoords || Boolean(parsed.placeId);
      return {
        snapshot: {
          text,
          resolution: 'link',
          googleMapsUrl: text,
          placeId: parsed.placeId,
          lat: parsed.lat,
          lng: parsed.lng,
          formattedAddress: parsed.query ?? parsed.placeName,
          // Coordinates or a place id are routable; a bare shortened link is
          // only routable once expansion has recovered them above.
          verified: parsed.kind === 'full' && routable,
          resolvedAt: new Date(),
        },
        suggestions,
      };
    }
    // Invalid/unsupported link — treat as unresolved so the user can fix it.
    return {
      snapshot: { text, resolution: 'unresolved', verified: false },
      suggestions,
    };
  }

  // 3. Street-address heuristic. When Google credentials are configured,
  // verify through the Geocoding API so the destination becomes routing-ready
  // (coordinates, formatted address, place ID). Without credentials the
  // address stays accepted-but-unverified — never invented, never blocking.
  if (looksLikeStreetAddress(text)) {
    const key = process.env.GOOGLE_MAPS_SERVER_KEY;
    if (key) {
      try {
        const { geocodeAddress } = await import('@/server/routing/google');
        const geocoded = await geocodeAddress(key, text);
        if (geocoded) {
          return {
            snapshot: {
              text,
              resolution: 'street' as const,
              verified: true,
              formattedAddress: geocoded.formattedAddress,
              placeId: geocoded.placeId,
              lat: geocoded.lat,
              lng: geocoded.lng,
              resolvedAt: new Date(),
            },
            suggestions,
          };
        }
      } catch (error) {
        // Geocoding failure must never block order intake — the address
        // simply remains unverified.
        console.error('Geocoding failed, address left unverified:', error);
      }
    }
    return {
      snapshot: { text, resolution: 'street', verified: false },
      suggestions,
    };
  }

  // 4. Unresolved name, landmark, or nickname.
  return {
    snapshot: { text, resolution: 'unresolved', verified: false },
    suggestions,
  };
}

/** True when a snapshot is a confirmed, routable destination for trips (M3). */
export function isRoutable(snapshot: LocationSnapshot | undefined): boolean {
  if (!snapshot || !snapshot.verified) return false;
  return Boolean(
    (snapshot.lat !== undefined && snapshot.lng !== undefined) ||
    snapshot.placeId ||
    snapshot.formattedAddress,
  );
}
