import type { Order } from './operations';

/**
 * Synthetic M0 display fixtures. These records are not loaded from a database and must never
 * be replaced with real customer data in development screenshots or tests.
 */
export const DEMO_BUSINESS_DATE = '2026-12-24';

export const demoOrders: Order[] = [
  {
    id: 'demo-order-001',
    date: DEMO_BUSINESS_DATE,
    customer: 'Demo customer A',
    phone: '',
    address: 'Synthetic delivery address A',
    fulfillment: 'delivery',
    items: [
      {
        id: 'demo-a-tray',
        product: 'tray',
        unitPrice: 6000,
        note: 'NO SHRIMP — allergy flag; confirm cross-contact handling',
        kitchen: 'packed',
        proteinOption: 'no_shrimp',
        allergyFlag: true,
      },
      {
        id: 'demo-a-individual',
        product: 'individual',
        unitPrice: 1500,
        note: 'Regular',
        kitchen: 'packed',
        proteinOption: 'regular',
      },
    ],
    fee: 0,
    discount: 0,
    payments: [
      {
        id: 'demo-payment-a1',
        amount: 2500,
        method: 'zelle',
        at: '2026-12-24T15:30:00Z',
      },
    ],
    state: 'open',
  },
  {
    id: 'demo-order-002',
    date: DEMO_BUSINESS_DATE,
    customer: 'Demo customer B',
    phone: '',
    address: 'Synthetic delivery address B',
    fulfillment: 'delivery',
    items: [
      {
        id: 'demo-b-tray-1',
        product: 'tray',
        unitPrice: 6000,
        note: 'Beef only',
        kitchen: 'packed',
        proteinOption: 'beef_only',
      },
      {
        id: 'demo-b-tray-2',
        product: 'tray',
        unitPrice: 6000,
        note: 'NO SHRIMP — allergy flag',
        kitchen: 'prepared',
        proteinOption: 'no_shrimp',
        allergyFlag: true,
      },
      {
        id: 'demo-b-individual',
        product: 'individual',
        unitPrice: 1500,
        note: 'Regular',
        kitchen: 'pending',
        proteinOption: 'regular',
      },
    ],
    fee: 0,
    discount: 0,
    payments: [],
    state: 'open',
  },
  {
    id: 'demo-order-003',
    date: DEMO_BUSINESS_DATE,
    customer: 'Demo pickup customer',
    phone: '',
    address: '',
    fulfillment: 'pickup',
    items: [
      {
        id: 'demo-c-individual',
        product: 'individual',
        unitPrice: 1500,
        note: 'Regular',
        kitchen: 'packed',
        proteinOption: 'regular',
      },
    ],
    fee: 0,
    discount: 0,
    payments: [],
    state: 'open',
  },
  {
    id: 'demo-order-004',
    date: '2026-12-25',
    customer: 'Demo future customer',
    phone: '',
    address: 'Synthetic delivery address D',
    fulfillment: 'delivery',
    items: [
      {
        id: 'demo-d-individual',
        product: 'individual',
        unitPrice: 1500,
        note: 'Regular',
        kitchen: 'pending',
        proteinOption: 'regular',
      },
    ],
    fee: 0,
    discount: 0,
    payments: [
      {
        id: 'demo-payment-d1',
        amount: 1500,
        method: 'cash',
        at: '2026-12-24T17:00:00Z',
      },
    ],
    state: 'open',
  },
];

export function demoOrdersForDate(date: string) {
  return demoOrders.filter((order) => order.date === date);
}
