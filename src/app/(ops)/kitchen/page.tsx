import type { Metadata } from 'next';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { DateNav } from '@/components/operations/date-nav';
import { KitchenBoard, type KitchenUnit } from '@/components/operations/kitchen-board';
import { PageHeader } from '@/components/operations/page-header';
import { StatStrip } from '@/components/operations/stat-strip';
import { getServerEnv } from '@/lib/env';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { listOrdersWithPayments } from '@/server/services/orders';

export const metadata: Metadata = { title: vi.kitchen.title };
export const dynamic = 'force-dynamic';

export default async function KitchenPage({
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
        <PageHeader title={vi.kitchen.title} />
        <ConfigurationNotice />
      </div>
    );
  }

  const rows = await listOrdersWithPayments(date);
  const units: KitchenUnit[] = rows
    .filter((row) => row.order.state !== 'canceled')
    .flatMap((row) =>
      row.order.items.map((item, index) => ({
        orderId: row.order._id.toString(),
        orderNumber: row.order.orderNumber,
        customerName: row.order.customerSnapshot.displayName,
        customerPhone: row.order.customerSnapshot.phoneE164,
        fulfillment: row.order.fulfillment,
        requestedWindow: row.order.requestedWindow
          ? {
              startLocal: row.order.requestedWindow.startLocal,
              endLocal: row.order.requestedWindow.endLocal,
            }
          : undefined,
        itemId: item.itemId,
        index: index + 1,
        productName: item.productName,
        proteinOption: item.proteinOption,
        note: item.note,
        allergyFlag: item.allergyFlag,
        kitchenState: item.kitchenState,
      })),
    );

  const unpacked = units.filter((unit) => unit.kitchenState !== 'packed').length;
  const allergyInProgress = units.filter(
    (unit) => unit.allergyFlag && unit.kitchenState !== 'packed',
  ).length;

  return (
    <div>
      <PageHeader title={vi.kitchen.title} actions={<DateNav />} />
      <StatStrip
        stats={[
          { label: vi.kitchen.portions, value: units.length },
          {
            label: vi.kitchen.toFinish,
            value: unpacked,
            tone: unpacked ? 'warning' : 'success',
          },
          {
            label: vi.kitchen.allergyNotPacked,
            value: allergyInProgress,
            tone: allergyInProgress ? 'destructive' : 'default',
          },
        ]}
      />
      <KitchenBoard units={units} />
    </div>
  );
}
