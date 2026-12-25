import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRICE,
  balance,
  businessDate,
  closeTrip,
  collected,
  dailyReport,
  deliverStop,
  isBusinessDate,
  orderTotal,
  paymentStatus,
  ready,
  recordPayment,
  reorderRemainingStops,
  reviseItemInstructions,
  setKitchenState,
  startTrip,
} from '../src/domain/operations.ts';
import type { Order } from '../src/domain/operations.ts';

const date = '2026-12-25';

function make(id = 'A'): Order {
  return {
    id,
    date,
    customer: `Customer ${id}`,
    phone: '+17135550100',
    address: `${id} synthetic test address`,
    fulfillment: 'delivery',
    items: [
      {
        id: 'one',
        product: 'tray',
        unitPrice: PRICE.tray,
        note: 'NO SHRIMP',
        kitchen: 'pending',
        proteinOption: 'no_shrimp',
        allergyFlag: true,
      },
      {
        id: 'two',
        product: 'individual',
        unitPrice: PRICE.individual,
        note: 'Regular',
        kitchen: 'pending',
        proteinOption: 'regular',
      },
    ],
    fee: 0,
    discount: 0,
    payments: [],
    state: 'open',
  };
}

function packed(id = 'A'): Order {
  let order = make(id);
  for (const item of order.items) {
    order = setKitchenState(order, item.id, 'prepared');
    order = setKitchenState(order, item.id, 'packed');
  }
  return order;
}

const payment = {
  id: 'payment1',
  amount: 2500,
  method: 'zelle' as const,
  at: '2026-12-25T18:00:00Z',
};

test('exact price, options and cents', () => {
  assert.equal(orderTotal(make()), 7500);
  assert.equal(make().items[0].note, 'NO SHRIMP');
  assert.equal(make().items[0].proteinOption, 'no_shrimp');
  assert.equal(make().items[0].allergyFlag, true);
  assert.throws(() => orderTotal({ ...make(), discount: 8000 }));
});

test('ready only after every item packed', () => {
  let order = make();
  assert.throws(() => setKitchenState(order, 'one', 'packed'));
  order = setKitchenState(order, 'one', 'prepared');
  order = setKitchenState(order, 'one', 'packed');
  assert.equal(ready(order), false);
  assert.equal(ready(packed()), true);
});

test('instruction revision resets affected item progress without touching other portions', () => {
  const original = packed();
  const revised = reviseItemInstructions(original, 'one', {
    note: 'BEEF ONLY — allergy flag',
    proteinOption: 'beef_only',
    allergyFlag: true,
  });
  assert.equal(revised.items[0].kitchen, 'pending');
  assert.equal(revised.items[1].kitchen, 'packed');
  assert.equal(ready(revised), false);
  assert.equal(reviseItemInstructions(original, 'one', {}), original);
});

test('partial payment and replay safe', () => {
  const order = recordPayment(make(), payment);
  assert.equal(balance(order), 5000);
  assert.equal(collected(order), 2500);
  assert.equal(paymentStatus(order), 'partial');
  assert.equal(recordPayment(order, payment), order);
  assert.throws(() => recordPayment(order, { ...payment, amount: 3000 }));
  assert.throws(() => recordPayment(order, { ...payment, id: 'new', amount: 6000 }));
  assert.throws(() => recordPayment(order, { ...payment, id: 'new2', at: 'not-a-date' }));
});

test('zero total order is coherent and cannot receive positive payment', () => {
  const zero = { ...make(), items: [], fee: 0, discount: 0 };
  assert.equal(orderTotal(zero), 0);
  assert.equal(balance(zero), 0);
  assert.equal(paymentStatus(zero), 'paid');
  assert.throws(() => recordPayment(zero, { ...payment, amount: 100 }));
});

test('trip rejects pending, pickup, duplicate and wrong day', () => {
  assert.throws(() => startTrip([make()], 't', date, ['A']));
  assert.throws(() => startTrip([{ ...packed(), fulfillment: 'pickup' }], 't', date, ['A']));
  assert.throws(() => startTrip([packed()], 't', date, ['A', 'A']));
  assert.throws(() => startTrip([packed()], 't', '2026-12-24', ['A']));
  assert.throws(() => startTrip([packed()], 't', 'not-a-date', ['A']));
});

test('trip snapshots selection; new ready orders wait for later', () => {
  const { orders, trip } = startTrip([packed('A'), packed('B'), packed('C')], 't', date, [
    'B',
    'A',
  ]);
  assert.deepEqual(
    trip.stops.map((stop) => stop.orderId),
    ['B', 'A'],
  );
  assert.equal(ready(orders[2]), true);
  assert.throws(() => startTrip(orders, 't2', date, ['C'], trip));
  assert.throws(() => setKitchenState(orders[0], 'one', 'pending'));
});

test('remaining stops may be reordered only as an exact pending permutation', () => {
  const { trip } = startTrip([packed('A'), packed('B'), packed('C')], 't', date, ['A', 'B', 'C']);
  const reordered = reorderRemainingStops(trip, ['C', 'A', 'B']);
  assert.deepEqual(
    reordered.stops.map((stop) => stop.orderId),
    ['C', 'A', 'B'],
  );
  assert.throws(() => reorderRemainingStops(trip, ['C', 'A']));
  assert.throws(() => reorderRemainingStops(trip, ['C', 'A', 'A']));
});

test('delivery and payment are independent; final stop requires return', () => {
  let state = startTrip([packed()], 't', date, ['A']);
  state = deliverStop(state.orders, state.trip, 'A', payment);
  assert.equal(state.orders[0].state, 'delivered');
  assert.equal(balance(state.orders[0]), 5000);
  assert.equal(state.trip.status, 'returning');
  assert.equal(deliverStop(state.orders, state.trip, 'A', payment).orders[0].payments.length, 1);
  state = closeTrip(state.orders, state.trip);
  assert.equal(state.trip.status, 'closed');
});

test('stops complete in sequence unless explicitly reordered', () => {
  const state = startTrip([packed('A'), packed('B')], 't', date, ['A', 'B']);
  assert.throws(() => deliverStop(state.orders, state.trip, 'B'));
  const reordered = reorderRemainingStops(state.trip, ['B', 'A']);
  const delivered = deliverStop(state.orders, reordered, 'B');
  assert.equal(delivered.orders.find((order) => order.id === 'B')?.state, 'delivered');
  assert.equal(delivered.orders.find((order) => order.id === 'A')?.state, 'assigned');
});

test('undelivered stops cannot vanish; release to ready queue', () => {
  let state = startTrip([packed('A'), packed('B')], 't', date, ['A', 'B']);
  state = deliverStop(state.orders, state.trip, 'A');
  assert.throws(() => closeTrip(state.orders, state.trip));
  state = closeTrip(state.orders, state.trip, true);
  assert.equal(ready(state.orders[1]), true);
  assert.equal(state.orders[0].state, 'delivered');
  assert.equal(state.trip.stops[1].state, 'returned');
});

test('Chicago date, including DST, and distinct cash receipt/order date', () => {
  assert.equal(businessDate('2026-12-25T02:00:00Z'), '2026-12-24');
  assert.equal(businessDate('2026-07-04T04:30:00Z'), '2026-07-03');
  assert.throws(() => businessDate('invalid'));
  const order = recordPayment({ ...make(), date: '2026-12-26' }, payment);
  assert.equal(dailyReport([order], date).bookedSales, 0);
  assert.equal(dailyReport([order], date).receipts, 2500);
  assert.equal(dailyReport([order], '2026-12-26').orderDateOutstanding, 5000);
});

test('business date validation rejects impossible calendar dates', () => {
  assert.equal(isBusinessDate('2026-02-28'), true);
  assert.equal(isBusinessDate('2026-02-30'), false);
  assert.equal(isBusinessDate('25/12/2026'), false);
});
