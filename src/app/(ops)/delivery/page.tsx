import type { Metadata } from 'next';
import Link from 'next/link';
import { CircleCheck, Clock, MapPin, TriangleAlert } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { DateNav } from '@/components/operations/date-nav';
import { PageHeader } from '@/components/operations/page-header';
import { StatStrip } from '@/components/operations/stat-strip';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { formatPhone } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { listOrdersWithPayments } from '@/server/services/orders';

export const metadata: Metadata = { title: vi.delivery.title };
export const dynamic = 'force-dynamic';

export default async function DeliveryPage({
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
        <PageHeader title={vi.delivery.title} />
        <ConfigurationNotice />
      </div>
    );
  }

  const rows = await listOrdersWithPayments(date);
  const active = rows.filter((row) => row.order.state !== 'canceled');
  const deliveries = active
    .filter((row) => row.order.fulfillment === 'delivery')
    .sort((a, b) =>
      (a.order.requestedWindow?.startLocal ?? '99:99').localeCompare(
        b.order.requestedWindow?.startLocal ?? '99:99',
      ),
    );
  const pickups = active
    .filter((row) => row.order.fulfillment === 'pickup')
    .sort((a, b) =>
      (a.order.requestedWindow?.startLocal ?? '99:99').localeCompare(
        b.order.requestedWindow?.startLocal ?? '99:99',
      ),
    );

  const isReady = (row: (typeof rows)[number]) =>
    row.order.items.length > 0 && row.order.items.every((item) => item.kitchenState === 'packed');
  const readyDeliveries = deliveries.filter(isReady);
  const preparingDeliveries = deliveries.filter((row) => !isReady(row));
  const dueCents = deliveries.reduce((sum, row) => sum + Math.max(row.balanceCents, 0), 0);
  const collectNowCents = readyDeliveries.reduce(
    (sum, row) => sum + Math.max(row.balanceCents, 0),
    0,
  );

  function renderDeliveryRow(row: (typeof rows)[number]) {
    const ready = isReady(row);
    const location = row.order.locationSnapshot;
    // Unresolved names/nicknames block trips; unverified street addresses and
    // links are still human-readable destinations — they only lack routing
    // optimization until confirmed (M3).
    const needsAddress = !location || location.resolution === 'unresolved' || !location.text.trim();
    const trays = row.order.items.filter((item) => item.productSku === 'TRAY').length;
    const individuals = row.order.items.filter((item) => item.productSku === 'INDIVIDUAL').length;
    return (
      <Link
        key={row.order._id.toString()}
        href={`/orders/${row.order._id.toString()}`}
        className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <article
          className={cn(
            'rounded-lg border bg-card px-4 py-3 transition-colors hover:border-input',
            needsAddress ? 'border-amber-300' : 'border-border',
          )}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-sm font-semibold text-foreground">
                {row.order.customerSnapshot.displayName}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {row.order.orderNumber}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-3 text-xs">
              {row.order.requestedWindow ? (
                <span className="flex items-center gap-1 font-medium text-foreground tabular-nums">
                  <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                  {row.order.requestedWindow.startLocal}
                  {row.order.requestedWindow.endLocal
                    ? `–${row.order.requestedWindow.endLocal}`
                    : ''}
                </span>
              ) : null}
              <span
                className={cn(
                  'flex items-center gap-1 font-medium',
                  ready ? 'text-success' : 'text-warning',
                )}
              >
                {ready ? <CircleCheck className="size-3.5" aria-hidden /> : null}
                {ready ? vi.delivery.ready : vi.delivery.preparing}
              </span>
            </div>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {location ? (
              <span
                className={cn(
                  'flex min-w-0 items-center gap-1',
                  needsAddress ? 'font-medium text-amber-700' : 'text-muted-foreground',
                )}
              >
                {needsAddress ? (
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                ) : (
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                )}
                <span className="truncate">
                  {location.text}
                  {location.unit ? ` · ${location.unit}` : ''}
                  {needsAddress ? ` — ${vi.location.shortWarning.toLowerCase()}` : ''}
                </span>
              </span>
            ) : (
              <span className="flex items-center gap-1 font-medium text-amber-700">
                <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                {vi.location.shortWarning}
              </span>
            )}
            <span className="text-muted-foreground tabular-nums">
              {formatPhone(row.order.customerSnapshot.phoneE164)}
            </span>
            <span className="text-muted-foreground">
              {[trays ? `${trays} khay` : '', individuals ? `${individuals} phần` : '']
                .filter(Boolean)
                .join(' · ')}
            </span>
            {row.balanceCents > 0 ? (
              <span className="font-semibold text-warning tabular-nums">
                {vi.delivery.collect} {formatCents(row.balanceCents)}
              </span>
            ) : (
              <span className="font-medium text-success">{vi.delivery.paidInFull}</span>
            )}
          </div>

          {row.order.deliveryInstructions ? (
            <p className="mt-2 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs leading-5 text-foreground">
              {row.order.deliveryInstructions}
            </p>
          ) : null}
        </article>
      </Link>
    );
  }

  return (
    <div>
      <PageHeader title={vi.delivery.title} actions={<DateNav />} />
      <StatStrip
        stats={[
          { label: vi.delivery.deliveries, value: deliveries.length },
          {
            label: vi.delivery.readyToLeave,
            value: `${readyDeliveries.length}/${deliveries.length}`,
            tone:
              readyDeliveries.length === deliveries.length && deliveries.length
                ? 'success'
                : 'default',
          },
          {
            label: vi.delivery.collectReady,
            value: formatCents(collectNowCents),
            tone: collectNowCents > 0 ? 'warning' : 'default',
          },
          {
            label: vi.delivery.outstandingTotal,
            value: formatCents(dueCents),
            tone: dueCents > 0 ? 'warning' : 'default',
          },
          { label: vi.delivery.pickups, value: pickups.length },
        ]}
      />

      {!deliveries.length ? (
        <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {vi.delivery.emptyDay}
        </p>
      ) : (
        <div className="grid gap-5">
          {readyDeliveries.length ? (
            <section>
              <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-foreground">
                {vi.delivery.readySection}
                <span className="text-xs font-normal text-muted-foreground">
                  {readyDeliveries.length} {vi.delivery.ordersCount}
                  {collectNowCents > 0
                    ? ` · ${vi.delivery.collect} ${formatCents(collectNowCents)}`
                    : ''}
                </span>
              </h2>
              <div className="grid gap-2.5">{readyDeliveries.map(renderDeliveryRow)}</div>
            </section>
          ) : null}
          {preparingDeliveries.length ? (
            <section>
              <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-foreground">
                {vi.delivery.preparingSection}
                <span className="text-xs font-normal text-muted-foreground">
                  {preparingDeliveries.length} {vi.delivery.ordersCount} —{vi.delivery.notYetPacked}
                </span>
              </h2>
              <div className="grid gap-2.5">{preparingDeliveries.map(renderDeliveryRow)}</div>
            </section>
          ) : null}
        </div>
      )}

      {pickups.length ? (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-foreground">
            {vi.delivery.pickupsSection}
          </h2>
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            {pickups.map((row) => (
              <Link
                key={row.order._id.toString()}
                href={`/orders/${row.order._id.toString()}`}
                className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 text-sm outline-none last:border-0 hover:bg-accent/50 focus-visible:bg-accent"
              >
                <div className="min-w-0">
                  <span className="font-medium">{row.order.customerSnapshot.displayName}</span>
                  <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                    {row.order.orderNumber}
                    {row.order.requestedWindow?.startLocal
                      ? ` · ${row.order.requestedWindow.startLocal}`
                      : ''}
                  </span>
                </div>
                {row.balanceCents > 0 ? (
                  <span className="shrink-0 text-sm font-semibold text-warning tabular-nums">
                    {vi.delivery.collect} {formatCents(row.balanceCents)}
                  </span>
                ) : (
                  <span className="shrink-0 text-sm font-medium text-success">
                    {vi.paymentStates.paid}
                  </span>
                )}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <p className="mt-6 text-xs text-muted-foreground">{vi.trips.upcoming}</p>
    </div>
  );
}
