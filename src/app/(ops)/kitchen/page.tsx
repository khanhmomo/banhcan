import type { Metadata } from 'next';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { KitchenBoard, type KitchenUnit } from '@/components/operations/kitchen-board';
import { MetricCard } from '@/components/operations/metric-card';
import { PageHeader } from '@/components/operations/page-header';
import { getServerEnv } from '@/lib/env';
import { requireActor } from '@/server/auth/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { listOrdersWithPayments } from '@/server/services/orders';

export const metadata: Metadata = { title: 'Kitchen' };
export const dynamic = 'force-dynamic';

export default async function KitchenPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requireActor(['owner', 'operator', 'driver']);
  const params = await searchParams;
  const date = resolveBusinessDateParam(params.date);
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader
          eyebrow="Kitchen display"
          title="Kitchen"
          description="Per-portion preparation board."
        />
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
    )
    .sort((a, b) => {
      const rank = { pending: 0, prepared: 1, packed: 2 };
      return rank[a.kitchenState] - rank[b.kitchenState];
    });

  const outstanding = units.filter((unit) => unit.kitchenState !== 'packed').length;
  const allergy = units.filter((unit) => unit.allergyFlag && unit.kitchenState !== 'packed').length;

  return (
    <div>
      <PageHeader
        eyebrow="Kitchen display"
        title="Kitchen"
        description={`Portion-level preparation for ${date}. Allergy instructions are always visible in red.`}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <MetricCard label="Portions" value={units.length} />
        <MetricCard
          label="Outstanding"
          value={outstanding}
          tone={outstanding ? 'warning' : 'success'}
        />
        <MetricCard
          label="Allergy alerts"
          value={allergy}
          tone={allergy ? 'destructive' : 'default'}
        />
      </div>
      <KitchenBoard units={units} />
    </div>
  );
}
