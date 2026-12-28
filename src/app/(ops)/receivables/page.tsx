import type { Metadata } from 'next';

import { PageHeader } from '@/components/operations/page-header';
import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { ReceivablesList, type ReceivableRow } from '@/components/operations/receivables-list';
import { getServerEnv } from '@/lib/env';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { listOutstandingOrders } from '@/server/services/reports';
import { listPaymentsForOrders, netPaymentCents, orderTotalCents } from '@/server/services/payments';

export const metadata: Metadata = { title: 'Chưa thu tiền' };
export const dynamic = 'force-dynamic';

export default async function ReceivablesPage() {
  await requireSession();
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader title="Chưa thu tiền" />
        <ConfigurationNotice />
      </div>
    );
  }

  const outstanding = await listOutstandingOrders(100);
  const payments = await listPaymentsForOrders(outstanding.map((row) => row.order._id));
  const byOrder = new Map<string, number>();
  for (const payment of payments) {
    const key = payment.orderId.toString();
    byOrder.set(key, (byOrder.get(key) ?? 0) + (payment.kind === 'receipt' ? payment.cents : -payment.cents));
  }

  const rows: ReceivableRow[] = outstanding.map(({ order, balanceCents }) => ({
    orderId: order._id.toString(),
    orderNumber: order.orderNumber,
    customerName: order.customerSnapshot.displayName,
    customerPhone: order.customerSnapshot.phoneE164,
    businessDate: order.businessDate,
    totalCents: orderTotalCents(order),
    paidCents: Math.max(netPaymentCents(payments.filter((p) => p.orderId.equals(order._id))), 0),
    balanceCents,
    delivered: order.state === 'delivered' || order.state === 'picked_up',
  }));

  return (
    <div>
      <PageHeader title="Chưa thu tiền" />
      {rows.length ? (
        <ReceivablesList rows={rows} />
      ) : (
        <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {vi.reports.outstandingEmpty}
        </p>
      )}
    </div>
  );
}
