/**
 * One-time (idempotent) repair: expand shortened Google Maps links that were
 * snapshotted before server-side expansion existed. Updates unverified
 * Address Book locations and non-final order snapshots so packed orders
 * become routable. Safe to re-run — already-routable records are skipped.
 */
import { readFileSync } from 'node:fs';

import { MongoClient } from 'mongodb';

import { parseEnv } from '../src/lib/env-schema.ts';
import { parseGoogleMapsLink } from '../src/lib/maps-link.ts';
import { expandShortMapsLink } from '../src/server/services/maps-expansion.ts';

// The server geocoder module is server-only; scripts inline the equivalent.
async function geocode(
  apiKey: string,
  address: string,
): Promise<{ lat: number; lng: number; placeId?: string; formattedAddress?: string } | null> {
  try {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('address', address);
    url.searchParams.set('key', apiKey);
    url.searchParams.set('bounds', '29.3,-96.0|30.4,-94.7');
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      status: string;
      results?: Array<{
        geometry: { location: { lat: number; lng: number } };
        place_id?: string;
        formatted_address?: string;
      }>;
    };
    const first = data.results?.[0];
    if (!first) return null;
    return {
      lat: first.geometry.location.lat,
      lng: first.geometry.location.lng,
      placeId: first.place_id,
      formattedAddress: first.formatted_address,
    };
  } catch {
    return null;
  }
}

async function enrich(parsed: {
  lat?: number;
  lng?: number;
  placeId?: string;
  query?: string;
  placeName?: string;
}): Promise<void> {
  const hasCoords = parsed.lat !== undefined && parsed.lng !== undefined;
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (hasCoords || parsed.placeId || !parsed.query || !key) return;
  const geocoded = await geocode(key, parsed.query);
  if (!geocoded) return;
  parsed.lat = geocoded.lat;
  parsed.lng = geocoded.lng;
  if (geocoded.placeId) parsed.placeId = geocoded.placeId;
  if (geocoded.formattedAddress) parsed.query = geocoded.formattedAddress;
}

for (const file of ['.env.local', '.env']) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // File does not exist; process env still applies.
  }
}

function isShortLink(url?: string): boolean {
  if (!url) return false;
  const parsed = parseGoogleMapsLink(url);
  return parsed.valid && parsed.kind === 'shortened';
}

const env = parseEnv(process.env);
if (!env.MONGODB_URI) {
  console.error('MONGODB_URI is required.');
  process.exit(1);
}

const client = new MongoClient(env.MONGODB_URI, { appName: 'banh-can-ops-link-repair' });
try {
  await client.connect();
  const db = client.db(env.MONGODB_DB);

  // 1. Address Book locations whose only link is an unexpanded short link.
  const locations = await db
    .collection('locations')
    .find({ verification: 'unverified', googleMapsUrl: { $type: 'string' } })
    .toArray();
  let locationsFixed = 0;
  for (const location of locations) {
    if (!isShortLink(location.googleMapsUrl)) continue;
    const expanded = await expandShortMapsLink(location.googleMapsUrl);
    if (!expanded) {
      console.log(`  skip location "${location.displayName}" — expansion failed`);
      continue;
    }
    const { parsed } = expanded;
    await enrich(parsed);
    if (parsed.lat === undefined || parsed.lng === undefined) {
      console.log(`  skip location "${location.displayName}" — no coordinates in expansion`);
      continue;
    }
    const set: Record<string, unknown> = {
      lat: parsed.lat,
      lng: parsed.lng,
      verification: 'verified',
      updatedAt: new Date(),
    };
    if (parsed.placeId) set.placeId = parsed.placeId;
    const label = parsed.query ?? parsed.placeName;
    if (label) set.formattedAddress = label;
    await db
      .collection('locations')
      .updateOne({ _id: location._id }, { $set: set, $inc: { version: 1 } });
    locationsFixed += 1;
    console.log(`  fixed location "${location.displayName}" → ${parsed.lat},${parsed.lng}`);
  }

  // 2. Non-final orders with unroutable short-link snapshots.
  const orders = await db
    .collection('orders')
    .find({
      state: { $nin: ['delivered', 'picked_up', 'canceled'] },
      deletedAt: { $exists: false },
      'locationSnapshot.googleMapsUrl': { $type: 'string' },
      $or: [
        { 'locationSnapshot.verified': false },
        { 'locationSnapshot.lat': { $exists: false } },
      ],
    })
    .toArray();
  let ordersFixed = 0;
  for (const order of orders) {
    const snapshot = order.locationSnapshot;
    if (!isShortLink(snapshot?.googleMapsUrl)) continue;
    if (snapshot.lat !== undefined && snapshot.lng !== undefined && snapshot.verified) continue;
    const expanded = await expandShortMapsLink(snapshot.googleMapsUrl);
    if (!expanded) {
      console.log(`  skip order ${order.orderNumber} — expansion failed`);
      continue;
    }
    const { parsed } = expanded;
    await enrich(parsed);
    if (parsed.lat === undefined || parsed.lng === undefined) {
      console.log(`  skip order ${order.orderNumber} — no coordinates in expansion`);
      continue;
    }
    const set: Record<string, unknown> = {
      'locationSnapshot.lat': parsed.lat,
      'locationSnapshot.lng': parsed.lng,
      'locationSnapshot.verified': true,
      'locationSnapshot.resolvedAt': new Date(),
      updatedAt: new Date(),
    };
    if (parsed.placeId) set['locationSnapshot.placeId'] = parsed.placeId;
    const label = parsed.query ?? parsed.placeName;
    if (label) set['locationSnapshot.formattedAddress'] = label;
    await db.collection('orders').updateOne({ _id: order._id }, { $set: set, $inc: { version: 1 } });
    ordersFixed += 1;
    console.log(`  fixed order ${order.orderNumber} → ${parsed.lat},${parsed.lng}`);
  }

  console.log(`Repair complete: ${locationsFixed} locations, ${ordersFixed} orders.`);
} finally {
  await client.close();
}
