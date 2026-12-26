import { readFileSync } from 'node:fs';
for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
}
const mongodb = await import('mongodb');
const client = new mongodb.MongoClient(process.env.MONGODB_URI!);
await client.connect();
const db = client.db(process.env.MONGODB_DB ?? 'banhcan');

const orders = await db.collection('orders').find({}).toArray();
const trips = await db.collection('trips').find({}).toArray();
console.log(
  `orders: ${orders.length} (${orders.filter((o) => o.isTest).length} test, ${orders.filter((o) => !o.isTest).length} real, ${orders.filter((o) => o.deletedAt).length} already deleted)`,
);
for (const order of orders) {
  console.log(
    `  ${order.orderNumber} ${order.customerSnapshot.displayName} state=${order.state} test=${Boolean(order.isTest)} trip=${order.tripId ? 'yes' : 'no'} deleted=${Boolean(order.deletedAt)}`,
  );
}
console.log(`trips: ${trips.length}`);
for (const trip of trips) {
  console.log(
    `  ${trip.tripNumber} status=${trip.status} test=${trip.isTest} stops=${trip.stops.length} activeKey=${trip.activeKey ?? '—'}`,
  );
}
await client.close();
process.exit(0);
