// Prepares the mobile-QA dataset: delivery origin plus an active trip built
// from the stress orders seeded by seed-demo.ts. Runs only against the
// isolated in-memory database pointed to by MONGODB_URI.
export {};

const device = { device: 'mobile-qa-prep' };

async function main() {
  const { businessDate } = await import('../src/domain/operations.ts');
  const { getDb } = await import('../src/server/db/mongo.ts');
  const settings = await import('../src/server/services/settings.ts');
  const ordersSvc = await import('../src/server/services/orders.ts');
  const kitchenSvc = await import('../src/server/services/kitchen.ts');
  const tripsSvc = await import('../src/server/services/trips.ts');

  const today = businessDate(new Date().toISOString());
  const db = await getDb();

  // Origin: full-resolution Maps URL with coordinates (verified + routable).
  await settings.setDeliveryOrigin(device, {
    text: 'https://www.google.com/maps/place/11700+Bellaire+Blvd/@29.7018,-95.5566,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
  });

  // Candidate stops: today's packed delivery orders, preferring the stress
  // cases (raw URLs, long instructions, many portions).
  const candidates = await db
    .collection('orders')
    .find({
      businessDate: today,
      fulfillment: 'delivery',
      state: 'open',
      deletedAt: { $exists: false },
    })
    .sort({ createdAt: -1 })
    .limit(40)
    .toArray();

  const stressFirst = candidates.filter((order) =>
    order.locationSnapshot?.text?.startsWith('http'),
  );
  const others = candidates.filter((order) => !order.locationSnapshot?.text?.startsWith('http'));

  const chosen: string[] = [];

  // Stress orders first — raw-URL location text is the point of the test.
  for (const order of stressFirst.slice(0, 2)) {
    chosen.push(order._id.toString());
    // Ensure resolvable+routable: resolve with a coordinate-bearing URL.
    if (!order.locationSnapshot?.verified) {
      const fresh = await ordersSvc.getOrder(order._id.toString());
      await ordersSvc.resolveOrderLocation(device, order._id.toString(), {
        text: 'https://www.google.com/maps/@29.6512,-95.4155,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
        confirmManual: true,
        saveAsLocationName: '',
        expectedVersion: fresh.version,
      });
    }
    // Ensure fully packed.
    const packed = await ordersSvc.getOrder(order._id.toString());
    for (const item of packed.items) {
      if (item.kitchenState !== 'packed') {
        await kitchenSvc.setKitchenUnitState(device, packed._id.toString(), item.itemId, 'packed');
      }
    }
  }

  // Fill out the trip with normal orders so it has 4 stops.
  for (const order of others) {
    if (chosen.length >= 4) break;
    const id = order._id.toString();
    if (chosen.includes(id)) continue;
    const fresh = await ordersSvc.getOrder(id);
    if (!fresh.locationSnapshot?.verified) {
      await ordersSvc.resolveOrderLocation(device, id, {
        text: 'https://www.google.com/maps/place/8200+Broadway+St/@29.6547,-95.2855,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
        confirmManual: true,
        saveAsLocationName: '',
        expectedVersion: fresh.version,
      });
    }
    const packed = await ordersSvc.getOrder(id);
    if (!packed.items.every((item) => item.kitchenState === 'packed')) continue;
    chosen.push(id);
  }

  if (chosen.length < 2) throw new Error(`only ${chosen.length} eligible orders found`);

  const proposal = await tripsSvc.planTrip(device, {
    businessDate: today,
    orderIds: chosen,
    originText: '',
  });
  const started = await tripsSvc.startTrip(device, {
    businessDate: today,
    orderedIds: proposal.orderedIds,
    origin: proposal.origin,
    routeMetadata: {
      provider: proposal.provider,
      optimized: proposal.optimized,
      totalDistanceMeters: proposal.totalDistanceMeters,
      totalDurationSeconds: proposal.totalDurationSeconds,
      polyline: proposal.polyline,
      manualOverride: proposal.manualSequence,
    },
    creationIdempotencyKey: crypto.randomUUID(),
  });
  console.log(`trip started: ${started.tripId} with ${chosen.length} stops`);
}

await main();
process.exit(0);
