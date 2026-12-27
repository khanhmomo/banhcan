import type { Metadata } from 'next';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { DateNav } from '@/components/operations/date-nav';
import { FullscreenToggle } from '@/components/operations/fullscreen-toggle';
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
        quantity: item.quantity ?? 1,
        proteinOption: item.proteinOption,
        note: item.note,
        allergyFlag: item.allergyFlag,
        kitchenState: item.kitchenState,
      })),
    );

  const stateCounts = {
    pending: units.filter((unit) => unit.kitchenState === 'pending').length,
    prepared: units.filter((unit) => unit.kitchenState === 'prepared').length,
    packed: units.filter((unit) => unit.kitchenState === 'packed').length,
  };
  // Allergy safeguard: unpackaged allergy portions demand attention before
  // packing — packaging must never silently mix them up.
  const allergyUnpackaged = units.filter(
    (unit) => unit.allergyFlag && unit.kitchenState !== 'packed',
  ).length;

  return (
    <div>
      <PageHeader
        title={vi.kitchen.title}
        actions={
          <div className="flex items-center gap-2">
            <DateNav />
            <FullscreenToggle />
          </div>
        }
      />
      <StatStrip
        stats={[
          { label: vi.kitchen.portions, value: units.length },
          {
            label: vi.kitchenStates.pending,
            value: stateCounts.pending,
            tone: stateCounts.pending ? 'warning' : 'default',
          },
          { label: vi.kitchenStates.prepared, value: stateCounts.prepared },
          {
            label: vi.kitchenStates.packed,
            value: stateCounts.packed,
            tone: stateCounts.packed ? 'success' : 'default',
          },
        ]}
      />
      {allergyUnpackaged ? (
        <p className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm font-medium text-destructive">
          {vi.kitchen.allergyWarning(allergyUnpackaged)}
        </p>
      ) : null}
      <KitchenBoard units={units} />
    </div>
  );
}
