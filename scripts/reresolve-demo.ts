// One-off: re-resolve the Houston demo orders with Maps links carrying real
// coordinates so they become verified + routable immediately (the Geocoding
// API is not yet enabled on the project — once it is, street addresses
// verify automatically at creation).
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

const device = { device: 'houston-demo-reresolve' };

const links: Array<{ customer: string; link: string }> = [
  {
    customer: 'Cô Lan',
    link: 'https://www.google.com/maps/place/10720+Bellaire+Blvd/@29.7057,-95.5740,17z',
  },
  {
    customer: 'Anh Tuấn',
    link: 'https://www.google.com/maps/place/1000+Main+St/@29.7568,-95.3639,17z',
  },
  {
    customer: 'Chị Hương',
    link: 'https://www.google.com/maps/place/6100+Main+St/@29.7161,-95.4010,17z',
  },
  {
    customer: 'Chú Đức',
    link: 'https://www.google.com/maps/place/8400+Kirby+Dr/@29.6861,-95.4089,17z',
  },
];

async function main() {
  const [ordersSvc, mongodb] = await Promise.all([
    import('../src/server/services/orders.ts'),
    import('mongodb'),
  ]);
  const client = new mongodb.MongoClient(process.env.MONGODB_URI!);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB ?? 'banhcan');

  for (const entry of links) {
    const order = await db.collection('orders').findOne({
      'customerSnapshot.displayName': { $regex: entry.customer },
      isTest: true,
      deletedAt: { $exists: false },
    });
    if (!order) {
      console.log(`  no order found for ${entry.customer}`);
      continue;
    }
    await ordersSvc.resolveOrderLocation(device, order._id.toString(), {
      text: entry.link,
      confirmManual: false,
      saveAsLocationName: '',
      unit: '',
      expectedVersion: order.version,
    });
    const updated = await ordersSvc.getOrder(order._id.toString());
    const snap = updated.locationSnapshot;
    console.log(
      `  ${entry.customer}: verified=${snap?.verified} lat=${snap?.lat} lng=${snap?.lng} resolution=${snap?.resolution}`,
    );
  }
  await client.close();
  process.exit(0);
}

await main();
