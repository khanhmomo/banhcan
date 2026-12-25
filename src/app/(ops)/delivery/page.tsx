import type { Metadata } from 'next';
import Link from 'next/link';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { MetricCard } from '@/components/operations/metric-card';
import { PageHeader } from '@/components/operations/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { formatPhone } from '@/lib/labels';
import { requireActor } from '@/server/auth/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { listOrdersWithPayments } from '@/server/services/orders';

export const metadata: Metadata = { title: 'Delivery' };
export const dynamic = 'force-dynamic';

export default async function DeliveryPage({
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
          eyebrow="Delivery management"
          title="Delivery"
          description="Delivery queue and handoff details."
        />
        <ConfigurationNotice />
      </div>
    );
  }

  const rows = await listOrdersWithPayments(date);
  const deliveries = rows.filter(
    (row) => row.order.fulfillment === 'delivery' && row.order.state !== 'canceled',
  );
  const pickups = rows.filter(
    (row) => row.order.fulfillment === 'pickup' && row.order.state !== 'canceled',
  );
  const dueCents = deliveries.reduce((sum, row) => sum + Math.max(row.balanceCents, 0), 0);
  const readyCount = deliveries.filter((row) =>
    row.order.items.every((item) => item.kitchenState === 'packed'),
  ).length;

  return (
    <div>
      <PageHeader
        eyebrow="Delivery management"
        title="Delivery"
        description={`Deliveries for ${date}. Optimized trips and driver assignment arrive in M3 — this queue is the manual fallback.`}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Deliveries" value={deliveries.length} />
        <MetricCard label="Pickups" value={pickups.length} />
        <MetricCard label="Ready to leave" value={`${readyCount}/${deliveries.length}`} />
        <MetricCard
          label="To collect"
          value={formatCents(dueCents)}
          tone={dueCents > 0 ? 'warning' : 'success'}
        />
      </div>

      <div className="grid gap-3">
        {deliveries.map((row) => {
          const packed = row.order.items.every((item) => item.kitchenState === 'packed');
          return (
            <Link
              key={row.order._id.toString()}
              href={`/orders/${row.order._id.toString()}`}
              className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="transition-colors hover:border-primary/40">
                <CardContent className="grid gap-2 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-base font-black">
                      {row.order.customerSnapshot.displayName}
                    </p>
                    <div className="flex items-center gap-2">
                      <Badge variant={packed ? 'success' : 'warning'}>
                        {packed ? 'Ready' : 'Preparing'}
                      </Badge>
                      {row.balanceCents > 0 ? (
                        <Badge variant="destructive">Collect {formatCents(row.balanceCents)}</Badge>
                      ) : (
                        <Badge variant="success">Paid</Badge>
                      )}
                    </div>
                  </div>
                  {row.order.addressSnapshot ? (
                    <p className="text-sm font-semibold">
                      {row.order.addressSnapshot.line1}
                      {row.order.addressSnapshot.unit ? ` ${row.order.addressSnapshot.unit}` : ''},{' '}
                      {row.order.addressSnapshot.city}, {row.order.addressSnapshot.state}{' '}
                      {row.order.addressSnapshot.postalCode}
                    </p>
                  ) : null}
                  <p className="text-sm text-muted-foreground">
                    {row.order.orderNumber} · {formatPhone(row.order.customerSnapshot.phoneE164)}
                    {row.order.requestedWindow
                      ? ` · window ${row.order.requestedWindow.startLocal}–${row.order.requestedWindow.endLocal}`
                      : ''}
                  </p>
                  {row.order.deliveryInstructions ? (
                    <p className="rounded-xl bg-muted/50 p-3 text-sm font-semibold">
                      {row.order.deliveryInstructions}
                    </p>
                  ) : null}
                  <p className="text-xs font-bold text-muted-foreground">
                    Handoff:{' '}
                    {row.order.items
                      .map((item) => `${item.productName}`)
                      .join(' · ')}
                  </p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
        {!deliveries.length ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-muted-foreground">
              No deliveries scheduled for this date.
            </CardContent>
          </Card>
        ) : null}
      </div>

      {pickups.length ? (
        <div className="mt-8">
          <h2 className="mb-3 text-lg font-black">Pickups</h2>
          <div className="grid gap-2">
            {pickups.map((row) => (
              <Link
                key={row.order._id.toString()}
                href={`/orders/${row.order._id.toString()}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-bold">
                  {row.order.customerSnapshot.displayName} · {row.order.orderNumber}
                </span>
                {row.balanceCents > 0 ? (
                  <Badge variant="destructive">Collect {formatCents(row.balanceCents)}</Badge>
                ) : (
                  <Badge variant="success">Paid</Badge>
                )}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
