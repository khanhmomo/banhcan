import 'server-only';

import {
  itemFulfillmentQuantity,
  itemPromotionFreeQuantity,
  itemQuantity,
  lineTotalCents,
} from '@/lib/menu';

import { ObjectId } from 'mongodb';

import { getDb } from '@/server/db/mongo';
import type { OrderDocument, PaymentEventDocument } from '@/server/db/types';
import { businessDate as toBusinessDate } from '@/domain/operations';
import { listOrdersWithPayments } from '@/server/services/orders';
import {
  listPaymentsForOrders,
  netPaymentCents,
  orderTotalCents,
} from '@/server/services/payments';
import { chicagoLocalToUtc } from '@/server/services/time';

/**
 * Reports derive every value live from underlying orders and payment events.
 * Eligibility rules: soft-deleted orders (and events belonging to them, or to
 * permanently deleted orders) never contribute. Because nothing is aggregated or cached,
 * deleting or restoring an order recalculates every report automatically —
 * including payments recorded on dates different from the order date.
 */
function orderEligibleForReports(order: Pick<OrderDocument, 'deletedAt'> | undefined) {
  if (!order) return false; // permanently deleted or unknown order
  if (order.deletedAt) return false;
  return true;
}

async function filterEligibleEvents(
  events: PaymentEventDocument[],
): Promise<PaymentEventDocument[]> {
  if (events.length === 0) return events;
  const db = await getDb();
  const orderIds = [...new Set(events.map((event) => event.orderId.toString()))].map(
    (id) => new ObjectId(id),
  );
  const orders = await db
    .collection<OrderDocument>('orders')
    .find({ _id: { $in: orderIds } }, { projection: { deletedAt: 1 } })
    .toArray();
  const byId = new Map(orders.map((order) => [order._id.toString(), order]));
  return events.filter((event) => orderEligibleForReports(byId.get(event.orderId.toString())));
}

function addDays(businessDate: string, days: number) {
  const [year, month, day] = businessDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export async function dailyReport(businessDate: string) {
  const rows = await listOrdersWithPayments(businessDate);
  const active = rows.filter((row) => row.order.state !== 'canceled');
  const bookedCents = active.reduce((sum, row) => sum + row.totalCents, 0);
  const outstandingCents = active.reduce((sum, row) => sum + Math.max(row.balanceCents, 0), 0);
  // Dynamic product breakdown — quantities sold and sales amounts per
  // product line identity (sku+name+price), so custom items appear under
  // their own names and future products need no code change.
  const productMap = new Map<
    string,
    {
      name: string;
      /** Back-compatible paid quantity field. */
      quantity: number;
      paidQuantity: number;
      promotionalQuantity: number;
      fulfilledQuantity: number;
      salesCents: number;
    }
  >();
  for (const row of active) {
    for (const item of row.order.items) {
      const key = `${item.productSku}|${item.productName}|${item.unitPriceCents}`;
      const entry = productMap.get(key) ?? {
        name: item.productName,
        quantity: 0,
        paidQuantity: 0,
        promotionalQuantity: 0,
        fulfilledQuantity: 0,
        salesCents: 0,
      };
      const paidQuantity = itemQuantity(item);
      entry.quantity += paidQuantity;
      entry.paidQuantity += paidQuantity;
      entry.promotionalQuantity += itemPromotionFreeQuantity(item);
      entry.fulfilledQuantity += itemFulfillmentQuantity(item);
      // Sales intentionally use only paid quantities — promotional units
      // never increase revenue, balances, or outstanding amounts.
      entry.salesCents += lineTotalCents(item);
      productMap.set(key, entry);
    }
  }
  const productBreakdown = [...productMap.values()].sort((a, b) => b.salesCents - a.salesCents);

  const startUtc = chicagoLocalToUtc(businessDate, '00:00');
  const endUtc = chicagoLocalToUtc(addDays(businessDate, 1), '00:00');
  const rawEvents = await (
    await getDb()
  )
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ receivedAt: { $gte: startUtc, $lt: endUtc } })
    .sort({ receivedAt: 1 })
    .toArray();
  const events = await filterEligibleEvents(rawEvents);

  const receiptsByMethod: Record<string, number> = { cash: 0, zelle: 0, venmo: 0, other: 0 };
  const refundsByMethod: Record<string, number> = { cash: 0, zelle: 0, venmo: 0, other: 0 };
  const tipsByMethod: Record<string, number> = { cash: 0, zelle: 0, venmo: 0, other: 0 };
  for (const event of events) {
    if (event.kind === 'receipt') receiptsByMethod[event.method] += event.cents;
    else if (event.kind === 'refund') refundsByMethod[event.method] += event.cents;
    else if (event.kind === 'tip') tipsByMethod[event.method] += event.cents;
    else if (event.kind === 'tip_reversal') tipsByMethod[event.method] -= event.cents;
  }
  const totalReceiptsCents = Object.values(receiptsByMethod).reduce((sum, cents) => sum + cents, 0);
  const totalTipsCents = Object.values(tipsByMethod).reduce((sum, cents) => sum + cents, 0);

  const canceledCount = rows.filter((row) => row.order.state === 'canceled').length;
  return {
    orderCount: active.length,
    canceledCount,
    bookedCents,
    outstandingCents,
    productBreakdown,
    events,
    receiptsByMethod,
    refundsByMethod,
    tipsByMethod,
    totalReceiptsCents,
    totalTipsCents,
    // Total funds actually received = order payments + tips. Tips never
    // overlap with receipts — the kinds are disjoint — so this cannot
    // double-count any transaction.
    totalFundsCents: totalReceiptsCents + totalTipsCents,
    totalRefundsCents: Object.values(refundsByMethod).reduce((sum, cents) => sum + cents, 0),
  };
}

export async function receiptsTrend(endBusinessDate: string, days = 7) {
  const startUtc = chicagoLocalToUtc(addDays(endBusinessDate, -(days - 1)), '00:00');
  const endUtc = chicagoLocalToUtc(addDays(endBusinessDate, 1), '00:00');
  const rawEvents = await (
    await getDb()
  )
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ receivedAt: { $gte: startUtc, $lt: endUtc } })
    .toArray();
  const events = await filterEligibleEvents(rawEvents);

  const totals = new Map<string, number>();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    totals.set(addDays(endBusinessDate, -offset), 0);
  }
  for (const event of events) {
    if (event.kind === 'tip' || event.kind === 'tip_reversal') continue;
    const key = toBusinessDate(event.receivedAt.toISOString());
    const signed = event.kind === 'refund' ? -event.cents : event.cents;
    totals.set(key, (totals.get(key) ?? 0) + signed);
  }
  return [...totals.entries()].map(([date, cents]) => ({ date, cents }));
}

export async function listOutstandingOrders(limit = 50) {
  const db = await getDb();
  const orders = await db
    .collection<OrderDocument>('orders')
    .find({
      state: { $ne: 'canceled' },
      deletedAt: { $exists: false },
    })
    .sort({ businessDate: -1, createdAt: -1 })
    .limit(200)
    .toArray();
  const payments = await listPaymentsForOrders(orders.map((order) => order._id));
  const byOrder = new Map<string, PaymentEventDocument[]>();
  for (const payment of payments) {
    const key = payment.orderId.toString();
    byOrder.set(key, [...(byOrder.get(key) ?? []), payment]);
  }
  return orders
    .map((order) => {
      const events = byOrder.get(order._id.toString()) ?? [];
      const balanceCents = orderTotalCents(order) - netPaymentCents(events);
      return { order, balanceCents };
    })
    .filter((row) => row.balanceCents > 0)
    .slice(0, limit);
}
