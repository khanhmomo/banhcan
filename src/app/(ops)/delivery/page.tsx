import type { Metadata } from 'next';
import Link from 'next/link';
import { Clock, MapPin, TriangleAlert, Truck } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { DateNav } from '@/components/operations/date-nav';
import { PageHeader } from '@/components/operations/page-header';
import { StatStrip } from '@/components/operations/stat-strip';
import { TripPlanner, type PlannerRow } from '@/components/operations/trip-planner';
import { ReleaseReturnedButton } from '@/components/operations/release-returned-button';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { formatPhone } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { listOrdersWithPayments } from '@/server/services/orders';
import { getActiveTrip } from '@/server/services/trips';
import { getDeliveryOrigin } from '@/server/services/settings';
import { tripEligible } from '@/server/services/trips';
import { isRoutable } from '@/server/services/locations';

export const metadata: Metadata = { title: vi.delivery.title };
export const dynamic = 'force-dynamic';

type Row = Awaited<ReturnType<typeof listOrdersWithPayments>>[number];

function isReady(row: Row) {
  return (
    row.order.items.length > 0 && row.order.items.every((item) => item.kitchenState === 'packed')
  );
}

function toPlannerRow(row: Row): PlannerRow {
  const location = row.order.locationSnapshot;
  return {
    id: row.order._id.toString(),
    orderNumber: row.order.orderNumber,
    customerName: row.order.customerSnapshot.displayName,
    phone: row.order.customerSnapshot.phoneE164,
    locationText: location?.formattedAddress ?? location?.text ?? '',
    unit: location?.unit,
    windowStart: row.order.requestedWindow?.startLocal,
    windowEnd: row.order.requestedWindow?.endLocal,
    trays: row.order.items.filter((item) => item.productSku === 'TRAY').length,
    individuals: row.order.items.filter((item) => item.productSku === 'INDIVIDUAL').length,
    balanceCents: row.balanceCents,
    totalCents: row.totalCents,
    deliveryInstructions: row.order.deliveryInstructions,
    allergyNotes: row.order.items
      .filter((item) => item.allergyFlag)
      .map((item) => item.note || item.productName),
    isTest: Boolean(row.order.isTest),
  };
}

function SimpleRow({ row, tone }: { row: Row; tone?: 'success' | 'muted' }) {
  const location = row.order.locationSnapshot;
  const needsAddress = !location || location.resolution === 'unresolved' || !location.text.trim();
  return (
    <Link
      href={`/orders/${row.order._id.toString()}`}
      className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <article
        className={cn(
          'rounded-lg border bg-card px-4 py-3 transition-colors hover:border-input',
          needsAddress ? 'border-amber-300' : 'border-border',
          tone === 'muted' ? 'opacity-70' : '',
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
            {row.order.isTest ? (
              <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                {vi.orders.testBadge}
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-3 text-xs">
            {row.order.requestedWindow ? (
              <span className="flex items-center gap-1 font-medium text-foreground tabular-nums">
                <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                {row.order.requestedWindow.startLocal}
                {row.order.requestedWindow.endLocal ? `–${row.order.requestedWindow.endLocal}` : ''}
              </span>
            ) : null}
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
          {row.balanceCents > 0 ? (
            <span className="font-semibold text-warning tabular-nums">
              {vi.delivery.collect} {formatCents(row.balanceCents)}
            </span>
          ) : (
            <span className="font-medium text-success">{vi.delivery.paidInFull}</span>
          )}
        </div>
      </article>
    </Link>
  );
}

function Section({
  title,
  count,
  hint,
  children,
}: {
  title: string;
  count: number;
  hint?: string;
  children: React.ReactNode;
}) {
  if (!count) return null;
  return (
    <section>
      <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-foreground">
        {title}
        <span className="text-xs font-normal text-muted-foreground">
          {count} {vi.delivery.ordersCount}
          {hint ? ` — ${hint}` : ''}
        </span>
      </h2>
      {children}
    </section>
  );
}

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

  const [rows, activeTrip, origin] = await Promise.all([
    listOrdersWithPayments(date),
    getActiveTrip(),
    getDeliveryOrigin(),
  ]);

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

  // --- Queue groups -------------------------------------------------------
  const returnedReview = deliveries.filter((row) => row.order.deliveryReturn);
  const inTrip = deliveries.filter((row) => row.order.state === 'assigned');
  const delivered = deliveries.filter((row) => row.order.state === 'delivered');
  const open = deliveries.filter(
    (row) => row.order.state === 'open' && !row.order.tripId && !row.order.deliveryReturn,
  );

  const eligibleReal = open.filter((row) => tripEligible(row.order, { test: false }));
  const eligibleTest = open.filter((row) => tripEligible(row.order, { test: true }));
  const eligibleIds = new Set(
    [...eligibleReal, ...eligibleTest].map((row) => row.order._id.toString()),
  );

  const remaining = open.filter((row) => !eligibleIds.has(row.order._id.toString()));
  // Packed orders blocked only by an unverified/unroutable destination go to
  // "Cần bổ sung địa chỉ"; everything else not yet eligible is still cooking.
  const needsAddress = remaining.filter(
    (row) => isReady(row) && !isRoutable(row.order.locationSnapshot),
  );
  const preparing = remaining.filter((row) => !needsAddress.includes(row));

  const collectNowCents = eligibleReal.reduce((sum, row) => sum + Math.max(row.balanceCents, 0), 0);
  const dueCents = deliveries.reduce((sum, row) => sum + Math.max(row.balanceCents, 0), 0);

  return (
    <div>
      <PageHeader
        title={vi.delivery.title}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/delivery/history"
              className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent/50"
            >
              {vi.trips.historyTitle}
            </Link>
            <DateNav />
          </div>
        }
      />

      {activeTrip ? (
        <Link
          href="/delivery/trip"
          className="mb-4 flex items-center gap-3 rounded-lg border-2 border-primary bg-primary/5 px-4 py-3 outline-none transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Truck className="size-6 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-foreground">
              {vi.trips.activeTrip}
              {activeTrip.isTest ? ` — ${vi.trips.testTripBadge}` : ''}
            </p>
            <p className="text-xs text-muted-foreground">
              {vi.trips.progress(
                activeTrip.stops.filter((stop) => stop.status === 'delivered').length,
                activeTrip.stops.length,
              )}
            </p>
          </div>
          <span className="shrink-0 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">
            {vi.trips.activeTripCta} →
          </span>
        </Link>
      ) : null}

      <StatStrip
        stats={[
          { label: vi.delivery.deliveries, value: deliveries.length },
          {
            label: vi.delivery.readyToLeave,
            value: `${eligibleReal.length}/${deliveries.length}`,
            tone: eligibleReal.length ? 'success' : 'default',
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
          {returnedReview.length ? (
            <Section title={vi.trips.returnedReview} count={returnedReview.length}>
              <div className="grid gap-2.5">
                {returnedReview.map((row) => (
                  <div key={row.order._id.toString()} className="relative">
                    <SimpleRow row={row} />
                    <div className="mt-1 flex items-center gap-3 pl-1">
                      <span className="text-xs text-muted-foreground">
                        {(row.order.deliveryReturn as { reason?: string }).reason ?? ''}
                      </span>
                      <ReleaseReturnedButton orderId={row.order._id.toString()} />
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          ) : null}

          {eligibleReal.length ? (
            <Section
              title={vi.delivery.readySection}
              count={eligibleReal.length}
              hint={
                collectNowCents > 0
                  ? `${vi.delivery.collect} ${formatCents(collectNowCents)}`
                  : undefined
              }
            >
              <TripPlanner
                rows={eligibleReal.map(toPlannerRow)}
                isTest={false}
                originConfigured={Boolean(origin)}
                businessDate={date}
              />
            </Section>
          ) : null}

          <Section
            title={vi.delivery.preparingSection}
            count={preparing.length}
            hint={vi.delivery.notYetPacked}
          >
            <div className="grid gap-2.5">
              {preparing.map((row) => (
                <SimpleRow key={row.order._id.toString()} row={row} />
              ))}
            </div>
          </Section>

          <Section title={vi.trips.addressNeededSection} count={needsAddress.length}>
            <div className="grid gap-2.5">
              {needsAddress.map((row) => (
                <SimpleRow key={row.order._id.toString()} row={row} />
              ))}
            </div>
          </Section>

          <Section title={vi.trips.inTrip} count={inTrip.length}>
            <div className="grid gap-2.5">
              {inTrip.map((row) => (
                <SimpleRow key={row.order._id.toString()} row={row} />
              ))}
            </div>
          </Section>

          <Section title={vi.trips.deliveredSection} count={delivered.length}>
            <div className="grid gap-2.5">
              {delivered.map((row) => (
                <SimpleRow key={row.order._id.toString()} row={row} tone="muted" />
              ))}
            </div>
          </Section>

          {eligibleTest.length ? (
            <section className="rounded-lg border border-dashed border-amber-400 bg-amber-50/50 p-3">
              <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-amber-900">
                {vi.orders.testBadge} — {vi.delivery.readySection}
                <span className="text-xs font-normal text-amber-700">
                  {eligibleTest.length} {vi.delivery.ordersCount}
                </span>
              </h2>
              <TripPlanner
                rows={eligibleTest.map(toPlannerRow)}
                isTest
                originConfigured={Boolean(origin)}
                businessDate={date}
              />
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
    </div>
  );
}
