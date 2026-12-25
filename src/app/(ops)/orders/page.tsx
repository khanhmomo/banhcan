import type { Metadata } from 'next';
import Link from 'next/link';
import { Plus } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { DateNav } from '@/components/operations/date-nav';
import { OrdersTable, type OrderRow } from '@/components/operations/orders-table';
import { PageHeader } from '@/components/operations/page-header';
import { StatStrip } from '@/components/operations/stat-strip';
import { Button } from '@/components/ui/button';
import { getServerEnv } from '@/lib/env';
import { vi } from '@/lib/vi';
import { formatCents } from '@/lib/money';
import { requireSession } from '@/server/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { listOrdersWithPayments } from '@/server/services/orders';

export const metadata: Metadata = { title: vi.nav.orders };
export const dynamic = 'force-dynamic';

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requireSession();
  const params = await searchParams;
  const date = resolveBusinessDateParam(params.date);
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader title={vi.nav.orders} />
        <ConfigurationNotice />
      </div>
    );
  }

  const rows = await listOrdersWithPayments(date);
  const active = rows.filter((row) => row.order.state !== 'canceled');
  const bookedCents = active.reduce((sum, row) => sum + row.totalCents, 0);
  const collectedCents = active.reduce((sum, row) => sum + row.paidCents, 0);
  const outstandingCents = active.reduce((sum, row) => sum + Math.max(row.balanceCents, 0), 0);
  const readyCount = active.filter(
    (row) =>
      row.order.items.length > 0 && row.order.items.every((item) => item.kitchenState === 'packed'),
  ).length;

  const tableRows: OrderRow[] = rows.map((row) => ({
    id: row.order._id.toString(),
    orderNumber: row.order.orderNumber,
    customerName: row.order.customerSnapshot.displayName,
    customerPhone: row.order.customerSnapshot.phoneE164,
    fulfillment: row.order.fulfillment,
    state: row.order.state,
    trays: row.order.items.filter((item) => item.productSku === 'TRAY').length,
    portions: row.order.items.filter((item) => item.productSku === 'INDIVIDUAL').length,
    itemCount: row.order.items.length,
    packedCount: row.order.items.filter((item) => item.kitchenState === 'packed').length,
    paidCents: row.paidCents,
    totalCents: row.totalCents,
    balanceCents: row.balanceCents,
    windowStart: row.order.requestedWindow?.startLocal,
    windowEnd: row.order.requestedWindow?.endLocal,
    isTest: row.order.isTest ?? false,
    needsAddress:
      row.order.fulfillment === 'delivery' &&
      (!row.order.locationSnapshot ||
        row.order.locationSnapshot.resolution === 'unresolved' ||
        !row.order.locationSnapshot.text.trim()),
  }));

  return (
    <div>
      <PageHeader
        title={vi.nav.orders}
        actions={
          <>
            <DateNav />
            <Button asChild size="sm" className="h-9">
              <Link href={`/orders/new?date=${date}`}>
                <Plus aria-hidden />
                {vi.orders.newOrder}
              </Link>
            </Button>
          </>
        }
      />
      <StatStrip
        stats={[
          { label: vi.orders.summary.orders, value: active.length },
          { label: vi.orders.summary.booked, value: formatCents(bookedCents) },
          { label: vi.orders.summary.collected, value: formatCents(collectedCents) },
          {
            label: vi.orders.summary.outstanding,
            value: formatCents(outstandingCents),
            tone: outstandingCents > 0 ? 'warning' : 'default',
          },
          { label: vi.orders.summary.kitchenReady, value: `${readyCount}/${active.length}` },
        ]}
      />
      <OrdersTable rows={tableRows} />
    </div>
  );
}
