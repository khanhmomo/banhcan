// Adds a small set of demo orders with real Houston addresses to the
// operational database, so the family can try the trip flow — planning, map
// preview, active trip — with realistic geography. They are ordinary orders
// and can be deleted individually or in bulk like any other order.
import { randomUUID } from 'node:crypto';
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
    // File does not exist; process env still applies.
  }
}

const device = { device: 'houston-demo-seed' };

function businessDateToday(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.APP_TIME_ZONE ?? 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return parts;
}

const demo = [
  {
    customer: { displayName: 'Cô Lan (Demo)', phone: '7135559901' },
    address: '10720 Bellaire Blvd, Houston, TX 77072',
    items: [
      {
        productSku: 'PARTY_TRAY' as const,
        proteinOption: 'regular' as const,
        note: '',
        allergyFlag: false,
      },
    ],
    windowStart: '11:30',
    windowEnd: '12:30',
    instructions: 'Gọi trước khi đến 5 phút',
    payRatio: 1,
    method: 'zelle' as const,
  },
  {
    customer: { displayName: 'Anh Tuấn (Demo)', phone: '8325559902' },
    address: '1000 Main St, Houston, TX 77002',
    items: [
      {
        productSku: 'PARTY_TRAY' as const,
        proteinOption: 'regular' as const,
        note: '',
        allergyFlag: false,
      },
      {
        productSku: 'STANDARD' as const,
        proteinOption: 'no_shrimp' as const,
        note: 'Không tôm — dị ứng nặng',
        allergyFlag: true,
      },
    ],
    windowStart: '12:00',
    windowEnd: '13:00',
    instructions: 'Tòa nhà văn phòng, để ở sảnh lễ tân',
    payRatio: 0.5,
    method: 'cash' as const,
  },
  {
    customer: { displayName: 'Chị Hương (Demo)', phone: '2815559903' },
    address: '6100 Main St, Houston, TX 77005',
    items: [
      {
        productSku: 'STANDARD' as const,
        proteinOption: 'regular' as const,
        note: '',
        allergyFlag: false,
      },
      {
        productSku: 'STANDARD' as const,
        proteinOption: 'regular' as const,
        note: 'Nhiều hành lá',
        allergyFlag: false,
      },
    ],
    windowStart: '12:30',
    windowEnd: '13:30',
    instructions: '',
    payRatio: 0,
    method: 'cash' as const,
  },
  {
    customer: { displayName: 'Chú Đức (Demo)', phone: '3465559904' },
    address: '8400 Kirby Dr, Houston, TX 77054',
    items: [
      {
        productSku: 'PARTY_TRAY' as const,
        proteinOption: 'regular' as const,
        note: '',
        allergyFlag: false,
      },
    ],
    windowStart: '13:00',
    windowEnd: '14:00',
    instructions: 'Cổng sau, gọi khi tới nơi',
    payRatio: 0,
    method: 'zelle' as const,
  },
  {
    customer: { displayName: 'Bác Sáu (Demo)', phone: '7135559905' },
    address: '2600 Louisiana St, Houston, TX 77006',
    items: [
      {
        productSku: 'PARTY_TRAY' as const,
        proteinOption: 'regular' as const,
        note: '',
        allergyFlag: false,
      },
      {
        productSku: 'STANDARD' as const,
        proteinOption: 'beef_only' as const,
        note: 'Không rau sống',
        allergyFlag: false,
      },
    ],
    windowStart: '12:00',
    windowEnd: '13:00',
    instructions: 'Nhà mặt tiền, bấm chuông cửa',
    payRatio: 1,
    method: 'cash' as const,
  },
];

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is required (.env.local)');
    process.exit(1);
  }
  const [customersSvc, ordersSvc, paymentsSvc, kitchenSvc, settingsSvc, schema, mongodb] =
    await Promise.all([
      import('../src/server/services/customers.ts'),
      import('../src/server/services/orders.ts'),
      import('../src/server/services/payments.ts'),
      import('../src/server/services/kitchen.ts'),
      import('../src/server/services/settings.ts'),
      import('../src/server/db/schema.ts'),
      import('mongodb'),
    ]);

  const client = new mongodb.MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const dbName = process.env.MONGODB_DB ?? 'banhcan';
  await schema.migrateDatabase(client.db(dbName));
  await client.close();
  console.log(`database "${dbName}" migration verified`);

  const date = businessDateToday();
  console.log(`seeding test delivery orders for ${date}…`);

  // Configure a demo origin if none exists — never overwrite the family's.
  const existingOrigin = await settingsSvc.getDeliveryOrigin();
  if (!existingOrigin) {
    await settingsSvc.setDeliveryOrigin(device, {
      text: '11700 Bellaire Blvd, Houston, TX 77072',
    });
    console.log('demo origin set: 11700 Bellaire Blvd — update it in Cài đặt → Điểm xuất phát');
  } else {
    console.log('origin already configured — leaving it unchanged');
  }

  const prices: Record<string, number> = { PARTY_TRAY: 6000, STANDARD: 1500, TOM_ONLY: 2000, BO_ONLY: 1800 };

  for (const spec of demo) {
    const customerId = await customersSvc.createCustomer(device, {
      displayName: spec.customer.displayName,
      phone: spec.customer.phone,
      savedAddresses: [],
    });
    const orderId = await ordersSvc.createOrder(device, {
      customerId,
      creationIdempotencyKey: randomUUID(),
      businessDate: date,
      fulfillment: 'delivery',
      locationText: spec.address,
      unit: '',
      requestedWindowStart: spec.windowStart,
      requestedWindowEnd: spec.windowEnd,
      deliveryInstructions: spec.instructions,
      customerNotes: '',
      items: spec.items,
      feeCents: 0,
      discountCents: 0,
    });

    // Geocoding runs during creation when the server key exists; verify it worked.
    let order = await ordersSvc.getOrder(orderId);
    const locationState = order.locationSnapshot?.verified
      ? `verified ✓ (${order.locationSnapshot.lat?.toFixed(4)}, ${order.locationSnapshot.lng?.toFixed(4)})`
      : 'UNVERIFIED — geocoding did not confirm this address';
    console.log(`  ${spec.customer.displayName}: ${locationState}`);

    // Pack every portion so the order becomes trip-eligible.
    for (const item of order.items) {
      await kitchenSvc.setKitchenUnitState(device, orderId, item.itemId, 'packed');
    }

    // Record pre-departure payments for variety.
    if (spec.payRatio > 0) {
      order = await ordersSvc.getOrder(orderId);
      const total = order.items.reduce(
        (sum, item) => sum + (prices[item.productSku] ?? 0),
        0,
      );
      const cents = Math.round(total * spec.payRatio);
      await paymentsSvc.recordPayment(device, {
        orderId,
        amountCents: cents,
        method: spec.method,
        idempotencyKey: randomUUID(),
        note: '',
      });
      console.log(`    payment recorded: $${(cents / 100).toFixed(2)} (${spec.method})`);
    }
  }

  console.log('');
  console.log(`Done — ${demo.length} demo delivery orders are packed and ready:`);
  console.log('  • Giao hàng → Chờ giao hàng → Lên lộ trình → real Google Maps optimization + map');
  console.log('  • They are ordinary orders — delete them individually or in bulk like any other');
}

await main();
process.exit(0);
