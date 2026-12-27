// Seeds a realistic synthetic dataset for visual QA. Runs only against the
// isolated database pointed to by MONGODB_URI — never production data.
import { randomUUID } from 'node:crypto';

import { businessDate } from '../src/domain/operations.ts';

const device = { device: 'visual-qa-seed' };

function shiftDate(date: string, days: number) {
  const base = new Date(`${date}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

const customersData = [
  {
    displayName: 'Nguyen Tran',
    phone: '7135550101',
    addresses: [
      {
        label: 'Home',
        line1: '1200 Blossom Street',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77012',
        notes: 'Ring the bell twice',
      },
    ],
  },
  {
    displayName: 'Maria Gonzales',
    phone: '7135550102',
    addresses: [
      {
        label: 'Home',
        line1: '4820 Lockwood Drive',
        unit: 'Apt 204',
        city: 'Houston',
        state: 'TX',
        postalCode: '77026',
        notes: 'Gate code 4471',
      },
      {
        label: 'Work',
        line1: '910 Travis Street',
        unit: 'Suite 1400',
        city: 'Houston',
        state: 'TX',
        postalCode: '77002',
        notes: '',
      },
    ],
  },
  {
    displayName: 'Pham Thi Thu Huong',
    phone: '8325550103',
    addresses: [
      {
        label: 'Home',
        line1: '11111 Bellaire Boulevard',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77072',
        notes: '',
      },
    ],
  },
  {
    displayName: 'James & Patricia Richardson-Williams',
    phone: '2815550104',
    addresses: [
      {
        label: 'Home',
        line1: '330 North Sam Houston Parkway East',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77060',
        notes: 'Long driveway, park at the end',
      },
    ],
  },
  {
    displayName: 'Le Hoang',
    phone: '7135550105',
    addresses: [],
  },
  {
    displayName: 'Kim Vo',
    phone: '3465550106',
    addresses: [
      {
        label: 'Home',
        line1: '8745 Beechnut Street',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77036',
        notes: '',
      },
    ],
  },
  {
    displayName: 'Dung Nguyen',
    phone: '7135550107',
    addresses: [
      {
        label: 'Home',
        line1: '225 West Little York Road',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77076',
        notes: '',
      },
    ],
  },
  {
    displayName: 'Sarah Nguyen-Le',
    phone: '8325550108',
    addresses: [
      {
        label: 'Home',
        line1: '6006 Dashwood Drive',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77081',
        notes: 'Call when outside',
      },
    ],
  },
  {
    displayName: 'Anh Tuan Bui',
    phone: '2815550109',
    addresses: [
      {
        label: 'Home',
        line1: '777 Dunlavy Street',
        unit: '',
        city: 'Houston',
        state: 'TX',
        postalCode: '77006',
        notes: '',
      },
    ],
  },
  {
    displayName: 'Christine Dao',
    phone: '7135550110',
    addresses: [
      {
        label: 'Home',
        line1: '4100 Montrose Boulevard',
        unit: 'Unit 12',
        city: 'Houston',
        state: 'TX',
        postalCode: '77006',
        notes: '',
      },
    ],
  },
  {
    displayName: 'Nguyễn Thị Thuỷ Tiên Trần Văn Hoàng Nam',
    phone: '7135550111',
    addresses: [],
  },
];

type ItemSpec = {
  productSku: 'STANDARD' | 'TOM_ONLY' | 'BO_ONLY' | 'PARTY_TRAY';
  proteinOption?: 'regular' | 'beef_only' | 'no_shrimp' | 'custom';
  note?: string;
  allergyFlag?: boolean;
};

const tray = (extra: Partial<ItemSpec> = {}): ItemSpec => ({ productSku: 'PARTY_TRAY', ...extra });
const portion = (extra: Partial<ItemSpec> = {}): ItemSpec => ({
  productSku: 'STANDARD',
  ...extra,
});

type OrderSpec = {
  customer: number;
  items: ItemSpec[];
  fulfillment?: 'delivery' | 'pickup';
  windowStart?: string;
  windowEnd?: string;
  feeCents?: number;
  discountCents?: number;
  paidRatio?: number;
  payMethod?: 'cash' | 'zelle';
  preparedCount?: number;
  packedCount?: number;
  instructions?: string;
  notes?: string;
  cancel?: boolean;
  dayOffset?: number;
  locationText?: string;
};

// 26 orders for a realistic busy day plus historical orders for trends.
const specs: OrderSpec[] = [
  {
    customer: 0,
    items: [tray(), tray()],
    windowStart: '10:00',
    windowEnd: '10:30',
    paidRatio: 1,
    payMethod: 'zelle',
    preparedCount: 2,
    packedCount: 2,
  },
  {
    customer: 1,
    items: [
      tray(),
      portion(),
      portion({
        proteinOption: 'no_shrimp',
        note: 'No shrimp — allergy, use separate oil',
        allergyFlag: true,
      }),
      portion(),
    ],
    windowStart: '10:30',
    windowEnd: '11:00',
    paidRatio: 0.5,
    payMethod: 'zelle',
    preparedCount: 2,
    packedCount: 1,
    instructions: 'Gate code 4471, leave on porch table',
  },
  {
    customer: 2,
    items: [tray(), tray({ proteinOption: 'beef_only', note: 'Beef only, no pork' })],
    windowStart: '11:00',
    windowEnd: '11:30',
    paidRatio: 0,
    preparedCount: 1,
  },
  {
    customer: 3,
    items: [tray()],
    windowStart: '11:00',
    windowEnd: '12:00',
    paidRatio: 1,
    payMethod: 'cash',
    preparedCount: 1,
    packedCount: 1,
    notes: 'Customer will wait outside in white SUV',
  },
  {
    customer: 4,
    items: [portion(), portion()],
    windowStart: '11:15',
    windowEnd: '11:45',
    paidRatio: 0,
    fulfillment: 'pickup',
  },
  {
    customer: 5,
    items: [tray(), tray(), tray()],
    windowStart: '11:30',
    windowEnd: '12:00',
    paidRatio: 0.25,
    payMethod: 'zelle',
    preparedCount: 3,
    packedCount: 3,
  },
  {
    customer: 6,
    items: [tray(), portion({ note: 'Extra green onion, sauce on the side' })],
    windowStart: '12:00',
    windowEnd: '12:30',
    paidRatio: 1,
    payMethod: 'cash',
    packedCount: 2,
  },
  {
    customer: 7,
    items: [
      portion({
        proteinOption: 'no_shrimp',
        note: 'Shrimp allergy — no contact',
        allergyFlag: true,
      }),
    ],
    windowStart: '12:00',
    windowEnd: '12:30',
    paidRatio: 0,
    fulfillment: 'pickup',
  },
  {
    customer: 8,
    items: [tray()],
    windowStart: '12:30',
    windowEnd: '13:00',
    paidRatio: 1,
    payMethod: 'zelle',
  },
  {
    customer: 9,
    items: [tray(), tray(), portion()],
    windowStart: '13:00',
    windowEnd: '13:30',
    paidRatio: 0,
    preparedCount: 1,
  },
  { customer: 0, items: [portion(), portion(), portion()], paidRatio: 0 },
  {
    customer: 1,
    items: [tray()],
    windowStart: '13:30',
    windowEnd: '14:00',
    paidRatio: 1,
    payMethod: 'cash',
  },
  {
    customer: 2,
    items: [
      tray(),
      tray({ proteinOption: 'custom', note: 'Half shrimp half beef if possible' }),
      portion(),
    ],
    windowStart: '14:00',
    windowEnd: '14:30',
    paidRatio: 0.5,
    payMethod: 'zelle',
    discountCents: 500,
  },
  {
    customer: 3,
    items: [tray()],
    windowStart: '14:00',
    windowEnd: '15:00',
    paidRatio: 0,
    cancel: true,
    notes: 'Customer canceled — wrong date',
  },
  {
    customer: 5,
    items: [portion()],
    windowStart: '14:30',
    windowEnd: '15:00',
    paidRatio: 1,
    payMethod: 'cash',
    packedCount: 1,
  },
  { customer: 6, items: [tray()], paidRatio: 0 },
  {
    customer: 7,
    items: [tray(), tray()],
    windowStart: '15:00',
    windowEnd: '15:30',
    paidRatio: 1,
    payMethod: 'zelle',
    preparedCount: 1,
  },
  {
    customer: 8,
    items: [portion(), portion({ note: 'Extra crispy' })],
    windowStart: '15:00',
    windowEnd: '15:30',
    paidRatio: 0,
  },
  {
    customer: 9,
    items: [tray()],
    windowStart: '15:30',
    windowEnd: '16:00',
    paidRatio: 0.5,
    payMethod: 'cash',
  },
  {
    customer: 4,
    items: [tray(), portion()],
    windowStart: '16:00',
    windowEnd: '16:30',
    paidRatio: 0,
    fulfillment: 'pickup',
  },
  { customer: 0, items: [tray()], windowStart: '16:30', windowEnd: '17:00', paidRatio: 0 },
  {
    customer: 3,
    items: [tray(), tray(), tray(), tray()],
    windowStart: '17:00',
    windowEnd: '17:30',
    paidRatio: 0.5,
    payMethod: 'zelle',
    feeCents: 500,
  },
  { customer: 1, items: [portion()], paidRatio: 0, fulfillment: 'pickup' },
  {
    customer: 2,
    items: [tray()],
    windowStart: '17:30',
    windowEnd: '18:00',
    paidRatio: 1,
    payMethod: 'zelle',
  },
  { customer: 6, items: [tray(), tray()], windowStart: '18:00', windowEnd: '18:30', paidRatio: 0 },
  {
    customer: 5,
    items: [portion(), portion(), portion(), portion()],
    windowStart: '18:00',
    windowEnd: '18:30',
    paidRatio: 1,
    payMethod: 'cash',
  },
  // Historical orders across the trailing week for the reports trend.
  {
    customer: 0,
    items: [tray(), tray()],
    paidRatio: 1,
    payMethod: 'zelle',
    packedCount: 2,
    dayOffset: -1,
  },
  { customer: 1, items: [tray()], paidRatio: 1, payMethod: 'cash', packedCount: 1, dayOffset: -1 },
  {
    customer: 2,
    items: [tray(), portion()],
    paidRatio: 1,
    payMethod: 'cash',
    packedCount: 2,
    dayOffset: -2,
  },
  {
    customer: 3,
    items: [tray(), tray(), tray()],
    paidRatio: 1,
    payMethod: 'zelle',
    packedCount: 3,
    dayOffset: -3,
  },
  { customer: 5, items: [tray()], paidRatio: 1, payMethod: 'cash', packedCount: 1, dayOffset: -4 },
  {
    customer: 6,
    items: [tray(), tray()],
    paidRatio: 1,
    payMethod: 'zelle',
    packedCount: 2,
    dayOffset: -5,
  },
  {
    customer: 7,
    items: [portion(), portion()],
    paidRatio: 1,
    payMethod: 'zelle',
    packedCount: 2,
    dayOffset: -6,
  },
  // Future order outstanding for a later date.
  { customer: 4, items: [tray(), tray()], paidRatio: 0.25, payMethod: 'zelle', dayOffset: 2 },
  // Location variety for visual QA: saved auto-link, unverified saved, unresolved nickname.
  {
    customer: 0,
    items: [tray()],
    paidRatio: 1,
    payMethod: 'cash',
    packedCount: 1,
    locationText: 'cho tan binh',
    windowStart: '11:45',
    windowEnd: '12:15',
  },
  {
    customer: 1,
    items: [portion(), portion()],
    paidRatio: 0,
    packedCount: 2,
    locationText: 'Nhà của Kha',
    windowStart: '12:15',
    windowEnd: '12:45',
  },
  {
    customer: 2,
    items: [
      tray(),
      portion({ proteinOption: 'no_shrimp', note: 'No shrimp — allergy', allergyFlag: true }),
    ],
    paidRatio: 0,
    packedCount: 2,
    locationText: 'Nhà chị Hạnh',
    windowStart: '13:00',
    windowEnd: '13:30',
    instructions: 'Call when close',
  },

  // Mobile stress cases: raw pasted Google Maps URLs (long unbroken strings),
  // very long Vietnamese names/instructions, and many-portion orders. These
  // are the inputs that historically broke the mobile viewport.
  {
    customer: 10,
    items: [tray(), portion({ note: 'Ít béo, nhiều hành lá, nước mắm riêng' })],
    paidRatio: 0,
    packedCount: 2,
    locationText:
      'https://www.google.com/maps/place/10900+Scarsdale+Blvd,+Houston,+TX+77089/@29.5931234,-95.2345678,17z/data=!3m1!4b1!4m5!3m4!1s0x864093cafe123456:0xabcdef1234567890!8m2!3d29.5931234!4d-95.2323791?entry=ttu',
    windowStart: '11:30',
    windowEnd: '12:00',
    instructions:
      'Gọi trước khi đến 10 phút giúp chị. Cổng sắt màu xanh bên phải, nhà cuối hẻm, để bánh trên bàn đá trước cửa nếu không ai ra nhận, chụp hình gửi qua tin nhắn giúp chị nha.',
  },
  {
    customer: 10,
    items: [
      portion({ note: 'Không hành' }),
      portion({
        note: 'Không tôm — dị ứng tôm, tuyệt đối không dùng chung dầu',
        allergyFlag: true,
        proteinOption: 'no_shrimp',
      }),
      portion({ note: 'Thêm nước mắm' }),
      portion(),
      portion(),
      portion({ note: 'Chín giòn hơn bình thường một chút' }),
    ],
    paidRatio: 0,
    packedCount: 6,
    locationText: 'https://maps.app.goo.gl/aBcDeFgHiJkLmNoPq',
    windowStart: '12:00',
    windowEnd: '12:30',
    instructions: 'Nhà trong khu chung cư, gọi khi tới cổng.',
  },
];

async function main() {
  const today = businessDate(new Date().toISOString());
  const [customersSvc, ordersSvc, paymentsSvc, kitchenSvc] = await Promise.all([
    import('../src/server/services/customers.ts'),
    import('../src/server/services/orders.ts'),
    import('../src/server/services/payments.ts'),
    import('../src/server/services/kitchen.ts'),
  ]);

  const customerIds: string[] = [];
  for (const data of customersData) {
    customerIds.push(
      await customersSvc.createCustomer(device, {
        displayName: data.displayName,
        phone: data.phone,
        savedAddresses: data.addresses.map((address) => ({ ...address })),
      }),
    );
  }
  console.log(`seeded ${customerIds.length} customers`);

  // Address Book entries: a verified market with Vietnamese aliases and a
  // manually confirmed home — order locationText below auto-links to these.
  const locationsSvc = await import('../src/server/services/locations.ts');
  await locationsSvc.createLocation(device, {
    displayName: 'Chợ Tân Bình',
    aliases: ['Cho Tan Binh', 'Chợ TB'],
    originalText: '8200 Broadway St, Houston 77061',
    formattedAddress: '8200 Broadway St, Houston, TX 77061, USA',
    googleMapsUrl:
      'https://www.google.com/maps/place/8200+Broadway+St/@29.6547,-95.2855,17z/data=!3m1!4b1!4m2!3m1!1sChIJd8BlQ2bQI4cRLm2VnKjVk3M',
    verification: 'manual',
    deliveryInstructions: 'Back entrance after 10am',
  });
  await locationsSvc.createLocation(device, {
    displayName: 'Nhà của Kha',
    aliases: ['nha kha'],
    originalText: '12345 Example Lane, Houston',
    verification: 'unverified',
  });
  console.log('seeded address book');

  const prices: Record<string, number> = { PARTY_TRAY: 6000, STANDARD: 1500, TOM_ONLY: 2000, BO_ONLY: 1800 };
  let count = 0;
  for (const spec of specs) {
    const customerId = customerIds[spec.customer];
    const customerData = customersData[spec.customer];
    const date = shiftDate(today, spec.dayOffset ?? 0);
    const fulfillment = spec.fulfillment ?? 'delivery';
    const homeAddress = customerData.addresses[0];
    const subtotal = spec.items.reduce((sum, item) => sum + prices[item.productSku], 0);
    const total = Math.max(subtotal + (spec.feeCents ?? 0) - (spec.discountCents ?? 0), 0);

    const orderId = await ordersSvc.createOrder(device, {
      customerId,
      creationIdempotencyKey: randomUUID(),
      businessDate: date,
      fulfillment,
      locationText:
        fulfillment === 'delivery'
          ? (spec.locationText ??
            (homeAddress
              ? `${homeAddress.line1}${homeAddress.unit ? ` ${homeAddress.unit}` : ''}, ${homeAddress.city}, ${homeAddress.state} ${homeAddress.postalCode}`
              : '1000 Seed Street, Houston, TX 77000'))
          : '',
      unit: '',
      requestedWindowStart: spec.windowStart,
      requestedWindowEnd: spec.windowEnd,
      deliveryInstructions: spec.instructions ?? '',
      customerNotes: spec.notes ?? '',
      items: spec.items.map((item) => ({
        productSku: item.productSku,
        proteinOption: item.proteinOption ?? 'regular',
        note: item.note ?? '',
        allergyFlag: item.allergyFlag ?? false,
      })),
      feeCents: spec.feeCents ?? 0,
      discountCents: spec.discountCents ?? 0,
    });
    count += 1;

    if (spec.cancel) {
      const order = await ordersSvc.getOrder(orderId);
      await ordersSvc.cancelOrder(device, orderId, {
        expectedVersion: order.version,
        reason: 'Customer canceled — wrong date',
      });
      continue;
    }

    if (spec.paidRatio) {
      const amount = Math.round(total * spec.paidRatio);
      if (amount > 0) {
        await paymentsSvc.recordPayment(device, {
          orderId,
          amountCents: amount,
          method: spec.payMethod ?? 'cash',
          idempotencyKey: randomUUID(),
          receivedAt: `${shiftDate(today, spec.dayOffset ?? 0)}T16:00:00.000Z`,
        });
      }
    }

    const order = await ordersSvc.getOrder(orderId);
    const packed = spec.packedCount ?? 0;
    const prepared = spec.preparedCount ?? 0;
    for (const [itemIndex, item] of order.items.entries()) {
      const target =
        itemIndex < packed
          ? 'packed'
          : itemIndex < Math.max(prepared, packed)
            ? 'prepared'
            : 'pending';
      if (target !== 'pending') {
        await kitchenSvc.setKitchenUnitState(device, orderId, item.itemId, target);
      }
    }
  }
  console.log(`seeded ${count} orders for ${today} and surrounding days`);
}

await main();

// The shared Mongo client keeps the event loop alive; exit explicitly.
process.exit(0);
