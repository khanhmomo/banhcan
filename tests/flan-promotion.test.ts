import assert from 'node:assert/strict';
import test from 'node:test';

import {
  flanFreeAllocationByIndex,
  flanFreeQuantityForPaid,
  flanPromotionTotals,
  fulfillmentLineLabel,
  itemFulfillmentQuantity,
  itemPromotionFreeQuantity,
  itemQuantity,
  summarizeItemLines,
} from '../src/lib/menu.ts';

const cases = [
  { paid: 1, free: 0, fulfilled: 1, subtotal: 250 },
  { paid: 9, free: 0, fulfilled: 9, subtotal: 2250 },
  { paid: 10, free: 2, fulfilled: 12, subtotal: 2500 },
  { paid: 11, free: 2, fulfilled: 13, subtotal: 2750 },
  { paid: 19, free: 2, fulfilled: 21, subtotal: 4750 },
  { paid: 20, free: 4, fulfilled: 24, subtotal: 5000 },
  { paid: 30, free: 6, fulfilled: 36, subtotal: 7500 },
] as const;

test('flan promotion tiers: free and fulfillment quantities are cumulative without a cap', () => {
  for (const expected of cases) {
    assert.equal(flanFreeQuantityForPaid(expected.paid), expected.free, `paid ${expected.paid}`);
    const totals = flanPromotionTotals([
      { productSku: 'FLAN', quantity: expected.paid, unitPriceCents: 250 },
    ]);
    assert.equal(totals.paidQuantity, expected.paid);
    assert.equal(totals.freeQuantity, expected.free);
    assert.equal(totals.fulfillmentQuantity, expected.fulfilled);
    assert.equal(totals.subtotalCents, expected.subtotal);
  }
});

test('flan promotion pools paid quantities across multiple line items', () => {
  const items = [
    { productSku: 'STANDARD', quantity: 2 },
    { productSku: 'FLAN', quantity: 6 },
    { productSku: 'FLAN', quantity: 4 },
  ];
  const totals = flanPromotionTotals(items);
  assert.deepEqual(
    [totals.paidQuantity, totals.freeQuantity, totals.fulfillmentQuantity],
    [10, 2, 12],
  );
  const allocations = flanFreeAllocationByIndex(items);
  assert.equal(allocations.get(0) ?? 0, 0, 'non-flan lines receive no allocation');
  assert.equal((allocations.get(1) ?? 0) + (allocations.get(2) ?? 0), 2);
  assert.equal(allocations.get(1), 1);
  assert.equal(allocations.get(2), 1);
});

test('summary quantities use immutable paid/free/fulfillment snapshots', () => {
  const item = {
    productSku: 'FLAN',
    productName: 'Bánh flan',
    unitPriceCents: 250,
    unitLabel: 'cái',
    quantity: 10,
    promotionFreeQuantity: 2,
    fulfillmentQuantity: 12,
  };
  assert.equal(itemQuantity(item), 10);
  assert.equal(itemPromotionFreeQuantity(item), 2);
  assert.equal(itemFulfillmentQuantity(item), 12);
  const [line] = summarizeItemLines([item]);
  assert.deepEqual(line, {
    name: 'Bánh flan',
    quantity: 12,
    paidQuantity: 10,
    freeQuantity: 2,
    unitLabel: 'cái',
  });
  assert.equal(fulfillmentLineLabel(line!), 'Bánh flan: 12 cái (10 mua + 2 tặng)');
});
