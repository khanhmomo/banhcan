import 'server-only';

import { getDb } from '@/server/db/mongo';
import type { PaymentEventDocument } from '@/server/db/types';
import { listOrdersWithPayments } from '@/server/services/orders';
import { chicagoLocalToUtc } from '@/server/services/time';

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
  const portions = active.reduce(
    (counts, row) => {
      for (const item of row.order.items) {
        if (item.productSku === 'TRAY') counts.trays += 1;
        else counts.individual += 1;
      }
      return counts;
    },
    { trays: 0, individual: 0 },
  );

  const startUtc = chicagoLocalToUtc(businessDate, '00:00');
  const endUtc = chicagoLocalToUtc(addDays(businessDate, 1), '00:00');
  const events = await (
    await getDb()
  )
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ receivedAt: { $gte: startUtc, $lt: endUtc } })
    .sort({ receivedAt: 1 })
    .toArray();

  const receiptsByMethod: Record<string, number> = { cash: 0, zelle: 0, venmo: 0, other: 0 };
  const refundsByMethod: Record<string, number> = { cash: 0, zelle: 0, venmo: 0, other: 0 };
  for (const event of events) {
    if (event.kind === 'receipt') receiptsByMethod[event.method] += event.cents;
    else refundsByMethod[event.method] += event.cents;
  }

  return {
    orderCount: active.length,
    canceledCount: rows.length - active.length,
    bookedCents,
    outstandingCents,
    portions,
    events,
    receiptsByMethod,
    refundsByMethod,
    totalReceiptsCents: Object.values(receiptsByMethod).reduce((sum, cents) => sum + cents, 0),
    totalRefundsCents: Object.values(refundsByMethod).reduce((sum, cents) => sum + cents, 0),
  };
}
