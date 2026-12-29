import type { Metadata } from 'next';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { DateNav } from '@/components/operations/date-nav';
import { FullscreenToggle } from '@/components/operations/fullscreen-toggle';
import { KitchenBoard, type KitchenUnit } from '@/components/operations/kitchen-board';
import { PageHeader } from '@/components/operations/page-header';
import { StatStrip } from '@/components/operations/stat-strip';
import { getServerEnv } from '@/lib/env';
import {
  fulfillmentLineLabel,
  itemFulfillmentQuantity,
  itemPromotionFreeQuantity,
  itemQuantity,
  summarizeItemLines,
} from '@/lib/menu';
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
  const activeRows = rows.filter((row) => row.order.state !== 'canceled');
  const units: KitchenUnit[] = activeRows.flatMap((row) =>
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
        quantity: itemFulfillmentQuantity(item),
        paidQuantity: itemQuantity(item),
        freeQuantity: itemPromotionFreeQuantity(item),
        unitLabel: item.unitLabel,
        proteinOption: item.proteinOption,
        note: item.note,
        allergyFlag: item.allergyFlag,
        kitchenState: item.kitchenState,
      })),
    );
  const preparationLines = summarizeItemLines(
    activeRows.flatMap((row) => row.order.items),
  );

  const quantityInState = (state: KitchenUnit['kitchenState']) =>
    units.reduce((sum, unit) => sum + (unit.kitchenState === state ? unit.quantity : 0), 0);
  const stateCounts = {
    pending: quantityInState('pending'),
    prepared: quantityInState('prepared'),
    packed: quantityInState('packed'),
  };
  // Allergy safeguard: unpackaged allergy portions demand attention before
  // packing — packaging must never silently mix them up.
  const allergyUnpackaged = units.reduce(
    (sum, unit) => sum + (unit.allergyFlag && unit.kitchenState !== 'packed' ? unit.quantity : 0),
    0,
  );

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
          {
            label: vi.kitchen.portions,
            value: units.reduce((sum, unit) => sum + unit.quantity, 0),
          },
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
      {preparationLines.length ? (
        <section className="mb-4 rounded-lg border border-border bg-card px-4 py-3">
          <h2 className="text-sm font-semibold">{vi.kitchen.dailyPreparation}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {preparationLines.map(fulfillmentLineLabel).join(' · ')}
          </p>
        </section>
      ) : null}
      <KitchenBoard units={units} />
    </div>
  );
}
