import type { Metadata } from 'next';
import Link from 'next/link';

import { DateNav } from '@/components/operations/date-nav';
import { PageHeader } from '@/components/operations/page-header';
import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { DeleteTripButton } from '@/components/operations/delete-trip-button';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { listTripsForDate, listTripPayments } from '@/server/services/trips';

export const metadata: Metadata = { title: vi.trips.historyTitle };
export const dynamic = 'force-dynamic';

function elapsed(start: Date, end?: Date): string {
  if (!end) return '—';
  const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
  if (minutes < 60) return `${minutes} phút`;
  return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
}

function timeOnly(date: Date): string {
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Chicago',
  });
}

export default async function TripHistoryPage({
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
        <PageHeader title={vi.trips.historyTitle} />
        <ConfigurationNotice />
      </div>
    );
  }

  const trips = await listTripsForDate(date);
  const enriched = await Promise.all(
    trips.map(async (trip) => {
      const payments = await listTripPayments(trip._id.toString());
      const receipts = payments.filter((event) => event.kind === 'receipt');
      const byMethod = new Map<string, number>();
      let total = 0;
      for (const receipt of receipts) {
        total += receipt.cents;
        byMethod.set(receipt.method, (byMethod.get(receipt.method) ?? 0) + receipt.cents);
      }
      // Amount collected before departure = paid before trip start on the
      // trip's orders. Distinguishing during-trip payments is exact because
      // stop payments carry tripId.
      return { trip, duringCents: total, byMethod };
    }),
  );

  return (
    <div>
      <PageHeader title={vi.trips.historyTitle} actions={<DateNav />} />
      {!enriched.length ? (
        <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {vi.trips.historyEmpty}
        </p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {enriched.map(({ trip, duringCents, byMethod }) => {
            const entries = trip.stops.flatMap((stop) => stop.orders);
            const delivered = entries.filter((order) => order.status === 'delivered');
            const unsuccessful = entries.filter((order) => order.status === 'returned');
            const preDepartureCents = entries.reduce(
              (sum, order) => sum + (order.paidAtStartCents ?? 0),
              0,
            );
            return (
              <article
                key={trip._id.toString()}
                className="rounded-lg border border-border bg-card"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-border px-4 py-2.5">
                  <h2 className="text-sm font-bold text-foreground">
                    {vi.trips.tripNumber} {trip.tripNumber}
                    {trip.status === 'canceled' ? (
                      <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                        {vi.trips.canceledBadge}
                      </span>
                    ) : null}
                  </h2>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {vi.trips.startedAt} {timeOnly(trip.startedAt)}
                    {trip.endedAt ? ` — ${vi.trips.endedAt} ${timeOnly(trip.endedAt)}` : ''}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-4 py-3 text-sm sm:grid-cols-3">
                  <p>
                    <span className="text-muted-foreground">{vi.trips.ordersInTrip}: </span>
                    <span className="font-medium tabular-nums">
                      {trip.stops.length} {vi.trips.stopsUnit} · {entries.length}{' '}
                      {vi.trips.ordersUnit}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">{vi.trips.deliveredCount}: </span>
                    <span className="font-medium tabular-nums text-success">
                      {delivered.length}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">{vi.trips.unsuccessfulCount}: </span>
                    <span className="font-medium tabular-nums text-destructive">
                      {unsuccessful.length}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">{vi.trips.totalDistance}: </span>
                    <span className="font-medium tabular-nums">
                      {trip.routeMetadata.totalDistanceMeters != null
                        ? `${(trip.routeMetadata.totalDistanceMeters / 1609.344).toFixed(1)} mi`
                        : '—'}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">{vi.trips.elapsed}: </span>
                    <span className="font-medium tabular-nums">
                      {elapsed(trip.startedAt, trip.endedAt)}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">{vi.trips.collectedDuringTrip}: </span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatCents(duringCents)}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">{vi.trips.collectedBeforeTrip}: </span>
                    <span className="font-medium tabular-nums">
                      {formatCents(preDepartureCents)}
                    </span>
                  </p>
                  {[...byMethod.entries()].map(([method, cents]) => (
                    <p key={method}>
                      <span className="text-muted-foreground">
                        {vi.methods[method as keyof typeof vi.methods] ?? method}:{' '}
                      </span>
                      <span className="font-medium tabular-nums">{formatCents(cents)}</span>
                    </p>
                  ))}
                </div>
                <ul className="border-t border-border/60 px-4 py-2">
                  {trip.stops.flatMap((stop) =>
                    stop.orders.map((order) => (
                      <li
                        key={order.orderId.toString()}
                        className="flex items-center gap-2 py-1 text-xs text-muted-foreground"
                      >
                        <span
                          className={
                            order.status === 'delivered'
                              ? 'font-medium text-success'
                              : order.status === 'canceled'
                                ? 'font-medium text-muted-foreground'
                                : 'font-medium text-destructive'
                          }
                        >
                          {order.status === 'delivered'
                            ? order.outcome === 'delivered_unpaid'
                              ? '◐'
                              : '✓'
                            : order.status === 'deferred'
                              ? '⏳'
                              : order.status === 'canceled'
                                ? '✕'
                                : '↩'}
                        </span>
                        <span className="font-medium text-foreground">{order.customerName}</span>
                        <span className="tabular-nums">{order.orderNumber}</span>
                        {order.exceptionReason ? <span>— {order.exceptionReason}</span> : null}
                      </li>
                    )),
                  )}
                </ul>
                {trip.status === 'closed' || trip.status === 'canceled' ? (
                  <div className="border-t border-border/60 px-4 py-2">
                    <DeleteTripButton tripId={trip._id.toString()} />
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        <Link href="/delivery" className="underline">
          ← {vi.delivery.title}
        </Link>
      </p>
    </div>
  );
}
