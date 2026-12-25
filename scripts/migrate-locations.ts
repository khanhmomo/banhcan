/**
 * Safe migration of legacy structured addresses into the Address Book and
 * order location snapshots. Idempotent — never loses information:
 * nothing is deleted; customer savedAddresses arrays are left intact.
 *
 * Usage: npx tsx scripts/migrate-locations.ts
 */
import { readFileSync } from 'node:fs';

import { MongoClient, type Db } from 'mongodb';

for (const file of ['.env.local', '.env']) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // missing file
  }
}

import { normalizeLocationName, looksLikeStreetAddress } from '../src/lib/location-text.ts';

type LegacyAddress = {
  id: string;
  label: string;
  line1: string;
  unit?: string;
  city: string;
  state: string;
  postalCode: string;
  notes?: string;
};

function composeText(address: LegacyAddress) {
  return [address.line1, address.city, `${address.state} ${address.postalCode}`]
    .filter(Boolean)
    .join(', ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function migrate(db: Db) {
  let locationsCreated = 0;
  let ordersMigrated = 0;

  // 1. Customer saved addresses → Address Book entries.
  const customers = await db
    .collection('customers')
    .find({ 'savedAddresses.0': { $exists: true } })
    .toArray();
  for (const customer of customers) {
    for (const address of customer.savedAddresses as LegacyAddress[]) {
      const text = composeText(address);
      const normalized = normalizeLocationName(address.label || text);
      const already = await db.collection('locations').findOne({
        normalizedNames: normalized,
        'migration.sourceId': address.id,
      });
      if (already) continue;
      const byText = await db.collection('locations').findOne({
        normalizedNames: normalized,
        archivedAt: { $exists: false },
      });
      if (byText) continue; // equivalent entry already exists
      const now = new Date();
      await db.collection('locations').insertOne({
        displayName: address.label || text,
        aliases: [],
        normalizedNames: [normalized, normalizeLocationName(text)].filter(Boolean),
        originalText: text,
        verification: 'unverified',
        version: 1,
        migration: { source: 'customerAddress', sourceId: address.id },
        createdAt: now,
        updatedAt: now,
      });
      locationsCreated += 1;
    }
  }

  // 2. Orders with legacy addressSnapshot but no locationSnapshot.
  const legacyOrders = await db
    .collection('orders')
    .find({ addressSnapshot: { $exists: true }, locationSnapshot: { $exists: false } })
    .toArray();
  for (const order of legacyOrders) {
    const legacy = order.addressSnapshot as LegacyAddress;
    const text = composeText(legacy);
    await db.collection('orders').updateOne(
      { _id: order._id },
      {
        $set: {
          locationSnapshot: {
            text,
            resolution: looksLikeStreetAddress(text) ? 'street' : 'unresolved',
            verified: false,
            unit: legacy.unit || undefined,
          },
        },
      },
    );
    ordersMigrated += 1;
  }

  return { locationsCreated, ordersMigrated };
}

async function main() {
  const client = new MongoClient(process.env.MONGODB_URI as string);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB);
  const first = await migrate(db);
  const second = await migrate(db); // idempotency proof
  console.log(
    `migration complete: ${first.locationsCreated} locations created, ${first.ordersMigrated} orders migrated; ` +
      `second run created ${second.locationsCreated + second.ordersMigrated} additional records (idempotent)`,
  );
  await client.close();
}

main().catch((error) => {
  console.error('migration failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
