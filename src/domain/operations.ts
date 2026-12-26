/** Pure domain rules. All money is integer USD cents; time is injected. */
export type Product = 'tray' | 'individual';
export type KitchenState = 'pending' | 'prepared' | 'packed';
export type Fulfillment = 'delivery' | 'pickup';
export type OrderState = 'open' | 'assigned' | 'delivered' | 'picked_up' | 'canceled';
export type PaymentMethod = 'cash' | 'zelle' | 'venmo' | 'other';
export type ProteinOption = 'regular' | 'beef_only' | 'no_shrimp' | 'custom';

export type Item = {
  id: string;
  product: Product;
  unitPrice: number;
  note: string;
  kitchen: KitchenState;
  proteinOption?: ProteinOption;
  allergyFlag?: boolean;
};

export type Payment = { id: string; amount: number; method: PaymentMethod; at: string };

export type Order = {
  id: string;
  date: string;
  customer: string;
  phone: string;
  address: string;
  fulfillment: Fulfillment;
  items: Item[];
  fee: number;
  discount: number;
  payments: Payment[];
  state: OrderState;
  tripId?: string;
};

export type TripStop = { orderId: string; state: 'pending' | 'delivered' | 'returned' };

export type Trip = {
  id: string;
  date: string;
  status: 'active' | 'returning' | 'closed';
  stops: TripStop[];
};

export const PRICE: Record<Product, number> = { tray: 6000, individual: 1500 };
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'zelle', 'venmo', 'other'];
// New transactions are restricted to cash and zelle. Venmo/other remain in
// the type only so historical records keep rendering unchanged.
export const ACTIVE_PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'zelle'];

export function requireCents(n: number): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid cents');
  return n;
}

export function isBusinessDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
  );
}

export function requireBusinessDate(value: string): string {
  if (!isBusinessDate(value)) throw new Error('Invalid business date');
  return value;
}

function requireInstant(value: string): string {
  if (!value || Number.isNaN(new Date(value).getTime())) throw new Error('Invalid timestamp');
  return value;
}

export function orderTotal(order: Order): number {
  const subtotal = order.items.reduce((sum, item) => sum + requireCents(item.unitPrice), 0);
  const total = subtotal + requireCents(order.fee) - requireCents(order.discount);
  return requireCents(total);
}

export function collected(order: Order): number {
  return order.payments.reduce((sum, payment) => sum + requireCents(payment.amount), 0);
}

export function balance(order: Order): number {
  return requireCents(orderTotal(order) - collected(order));
}

export function paymentStatus(order: Order): 'unpaid' | 'partial' | 'paid' {
  return balance(order) === 0 ? 'paid' : collected(order) === 0 ? 'unpaid' : 'partial';
}

export function ready(order: Order): boolean {
  return (
    order.state === 'open' &&
    order.items.length > 0 &&
    order.items.every((item) => item.kitchen === 'packed')
  );
}

export function setKitchenState(order: Order, itemId: string, next: KitchenState): Order {
  if (order.state !== 'open') throw new Error('Order is locked');
  const item = order.items.find((candidate) => candidate.id === itemId);
  if (!item) throw new Error('Item not found');
  if (item.kitchen === next) return order;
  if (next === 'packed' && item.kitchen !== 'prepared') {
    throw new Error('Prepare item before packing');
  }
  return {
    ...order,
    items: order.items.map((candidate) =>
      candidate.id === itemId ? { ...candidate, kitchen: next } : candidate,
    ),
  };
}

export type ItemInstructionRevision = {
  note?: string;
  proteinOption?: ProteinOption;
  allergyFlag?: boolean;
};

/**
 * Editing food instructions invalidates kitchen progress for that physical portion.
 * Server-side audit and authorization are added in M1; this function encodes the invariant.
 */
export function reviseItemInstructions(
  order: Order,
  itemId: string,
  revision: ItemInstructionRevision,
): Order {
  if (order.state !== 'open') throw new Error('Order is locked');
  const item = order.items.find((candidate) => candidate.id === itemId);
  if (!item) throw new Error('Item not found');

  const nextItem: Item = { ...item, ...revision };
  const changed =
    nextItem.note !== item.note ||
    nextItem.proteinOption !== item.proteinOption ||
    nextItem.allergyFlag !== item.allergyFlag;
  if (!changed) return order;

  return {
    ...order,
    items: order.items.map((candidate) =>
      candidate.id === itemId ? { ...nextItem, kitchen: 'pending' } : candidate,
    ),
  };
}

export function recordPayment(order: Order, payment: Payment): Order {
  const existing = order.payments.find((candidate) => candidate.id === payment.id);
  if (existing) {
    if (
      existing.amount !== payment.amount ||
      existing.method !== payment.method ||
      existing.at !== payment.at
    ) {
      throw new Error('Payment idempotency conflict');
    }
    return order;
  }
  if (order.state === 'canceled') throw new Error('Canceled order');
  if (
    !payment.id ||
    requireCents(payment.amount) === 0 ||
    payment.amount > balance(order) ||
    !ACTIVE_PAYMENT_METHODS.includes(payment.method) ||
    !requireInstant(payment.at)
  ) {
    throw new Error('Invalid payment');
  }
  return { ...order, payments: [...order.payments, payment] };
}

export function startTrip(
  orders: Order[],
  id: string,
  date: string,
  orderedIds: string[],
  active?: Trip,
): { orders: Order[]; trip: Trip } {
  requireBusinessDate(date);
  if (active && active.status !== 'closed') throw new Error('Close current trip first');
  if (!id || !orderedIds.length || new Set(orderedIds).size !== orderedIds.length) {
    throw new Error('Invalid selection');
  }
  const selected = orderedIds.map((idToSelect) => {
    const order = orders.find((candidate) => candidate.id === idToSelect);
    if (
      !order ||
      !ready(order) ||
      order.date !== date ||
      order.fulfillment !== 'delivery' ||
      !order.address.trim() ||
      order.tripId
    ) {
      throw new Error('Order not eligible');
    }
    return order;
  });
  const ids = new Set(selected.map((order) => order.id));
  return {
    orders: orders.map((order) =>
      ids.has(order.id) ? { ...order, state: 'assigned', tripId: id } : order,
    ),
    trip: {
      id,
      date,
      status: 'active',
      stops: orderedIds.map((orderId) => ({ orderId, state: 'pending' })),
    },
  };
}

export function reorderRemainingStops(trip: Trip, orderedPendingIds: string[]): Trip {
  if (trip.status !== 'active') throw new Error('Only active trips can be reordered');
  const pending = trip.stops.filter((stop) => stop.state === 'pending');
  if (
    pending.length !== orderedPendingIds.length ||
    new Set(orderedPendingIds).size !== orderedPendingIds.length ||
    !pending.every((stop) => orderedPendingIds.includes(stop.orderId))
  ) {
    throw new Error('Reorder must contain each remaining stop exactly once');
  }
  const completed = trip.stops.filter((stop) => stop.state !== 'pending');
  const reordered = orderedPendingIds.map((orderId) => {
    const stop = pending.find((candidate) => candidate.orderId === orderId);
    if (!stop) throw new Error('Reorder must contain each remaining stop exactly once');
    return stop;
  });
  return { ...trip, stops: [...completed, ...reordered] };
}

export function deliverStop(
  orders: Order[],
  trip: Trip,
  orderId: string,
  payment?: Payment,
): { orders: Order[]; trip: Trip } {
  const stop = trip.stops.find((candidate) => candidate.orderId === orderId);
  const order = orders.find((candidate) => candidate.id === orderId);
  if (!stop || !order || order.tripId !== trip.id) throw new Error('Stop not in trip');
  if (stop.state === 'delivered') {
    if (payment && recordPayment(order, payment) !== order) {
      throw new Error('Use payment action after delivery');
    }
    return { orders, trip };
  }
  if (trip.status !== 'active' || stop.state !== 'pending' || order.state !== 'assigned') {
    throw new Error('Stop not deliverable');
  }
  const nextStop = trip.stops.find((candidate) => candidate.state === 'pending');
  if (nextStop?.orderId !== orderId) {
    throw new Error('Stops must be completed in sequence; reorder remaining stops first');
  }
  const updated = {
    ...(payment ? recordPayment(order, payment) : order),
    state: 'delivered' as const,
  };
  const stops = trip.stops.map((candidate) =>
    candidate.orderId === orderId ? { ...candidate, state: 'delivered' as const } : candidate,
  );
  return {
    orders: orders.map((candidate) => (candidate.id === orderId ? updated : candidate)),
    trip: {
      ...trip,
      stops,
      status: stops.some((candidate) => candidate.state === 'pending') ? 'active' : 'returning',
    },
  };
}

export function closeTrip(
  orders: Order[],
  trip: Trip,
  confirmReturnPending = false,
): { orders: Order[]; trip: Trip } {
  if (trip.status === 'closed') return { orders, trip };
  const pending = new Set(
    trip.stops.filter((stop) => stop.state === 'pending').map((stop) => stop.orderId),
  );
  if (pending.size && !confirmReturnPending)
    throw new Error('Confirm return of undelivered orders');
  return {
    orders: orders.map((order) =>
      pending.has(order.id) && order.tripId === trip.id
        ? { ...order, state: 'open', tripId: undefined }
        : order,
    ),
    trip: {
      ...trip,
      status: 'closed',
      stops: trip.stops.map((stop) =>
        stop.state === 'pending' ? { ...stop, state: 'returned' } : stop,
      ),
    },
  };
}

export function businessDate(iso: string, timeZone = 'America/Chicago'): string {
  requireInstant(iso);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));
  return ['year', 'month', 'day']
    .map((key) => parts.find((part) => part.type === key)?.value)
    .join('-');
}

export function dailyReport(orders: Order[], date: string) {
  requireBusinessDate(date);
  const scheduled = orders.filter((order) => order.date === date && order.state !== 'canceled');
  const fulfilled = scheduled.filter(
    (order) => order.state === 'delivered' || order.state === 'picked_up',
  );
  const items = scheduled.flatMap((order) => order.items);
  return {
    scheduledOrders: scheduled.length,
    bookedSales: scheduled.reduce((sum, order) => sum + orderTotal(order), 0),
    fulfilledSales: fulfilled.reduce((sum, order) => sum + orderTotal(order), 0),
    orderDateOutstanding: scheduled.reduce((sum, order) => sum + balance(order), 0),
    receipts: orders
      .flatMap((order) => order.payments)
      .filter((payment) => businessDate(payment.at) === date)
      .reduce((sum, payment) => sum + payment.amount, 0),
    delivered: fulfilled.length,
    trayCount: items.filter((item) => item.product === 'tray').length,
    individualCount: items.filter((item) => item.product === 'individual').length,
  };
}
