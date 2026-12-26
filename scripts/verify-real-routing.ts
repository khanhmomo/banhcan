// Read-only verification: plan a trip through the REAL Google provider with
// the seeded Houston demo orders. Nothing is persisted (planTrip only
// proposes). Confirms the live API contract end-to-end.
import { readFileSync } from 'node:fs';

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

const [tripsSvc, mongodb] = await Promise.all([
  import('../src/server/services/trips.ts'),
  import('mongodb'),
]);
const client = new mongodb.MongoClient(process.env.MONGODB_URI!);
await client.connect();
const db = client.db(process.env.MONGODB_DB ?? 'banhcan');

const orders = await db
  .collection('orders')
  .find({ isTest: true, deletedAt: { $exists: false }, state: 'open' })
  .toArray();
console.log(`found ${orders.length} eligible test orders`);
if (orders.length) {
  const proposal = await tripsSvc.planTrip(
    { device: 'real-routing-verification' },
    {
      businessDate: orders[0]!.businessDate,
      orderIds: orders.map((order) => order._id.toString()),
      isTest: true,
    },
  );
  console.log(`provider: ${proposal.provider}, optimized: ${proposal.optimized}`);
  console.log(
    `totals: ${(proposal.totalDistanceMeters! / 1609.344).toFixed(1)} mi, ${Math.round(proposal.totalDurationSeconds! / 60)} min driving`,
  );
  console.log(`polyline: ${proposal.polyline ? `${proposal.polyline.length} chars` : 'MISSING'}`);
  proposal.stops.forEach((stop, index) => {
    const names = stop.orders.map((order) => order.customerName).join(', ');
    const warnings = stop.orders.flatMap((order) => order.windowWarning ?? []);
    console.log(
      `  ${index + 1}. ${names} — leg ${stop.legDistanceMeters != null ? (stop.legDistanceMeters / 1609.344).toFixed(1) + 'mi' : '—'} eta ~${stop.etaLocal ?? '—'}${warnings.length ? ` WARN: ${warnings.join('; ')}` : ''}`,
    );
  });
  if (proposal.warnings.length) console.log('warnings:', proposal.warnings);
}
await client.close();
process.exit(0);
