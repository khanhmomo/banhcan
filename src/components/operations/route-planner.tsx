'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowDown, ArrowUp, MapPin, TriangleAlert, X } from 'lucide-react';

import { formatCents } from '@/lib/money';
import { displayLocationText } from '@/lib/location-display';
import { vi } from '@/lib/vi';
import { planTripAction, startTripAction } from '@/server/actions/operations';
import type { TripProposal } from '@/server/services/trips';
import { RouteMap } from '@/components/operations/route-map';

function formatDuration(seconds: number | null): string {
  if (seconds == null) return '—';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} phút`;
  return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
}

function formatDistance(meters: number | null): string {
  if (meters == null) return '—';
  const miles = meters / 1609.344;
  return `${miles.toFixed(1)} mi`;
}

export function RoutePlanner({
  businessDate,
  orderIds,
}: {
  businessDate: string;
  orderIds: string[];
}) {
  const router = useRouter();
  const [ids, setIds] = useState<string[]>(orderIds);
  const [proposal, setProposal] = useState<TripProposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [startError, setStartError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const idempotencyKey = useRef(crypto.randomUUID());
  const planningRef = useRef(false);

  const plan = useCallback(
    async (orderedIds: string[], respectOrder: boolean) => {
      if (planningRef.current) return;
      planningRef.current = true;
      setLoading(true);
      setError(null);
      try {
        const result = await planTripAction({
          businessDate,
          orderIds: orderedIds,
          manualOrder: respectOrder ? orderedIds : undefined,
        });
        if ('proposal' in result && result.proposal) {
          setProposal(result.proposal);
          setIds(result.proposal.orderedIds);
        } else {
          setError('error' in result ? result.error : vi.common.genericError);
        }
      } finally {
        planningRef.current = false;
        setLoading(false);
      }
    },
    [businessDate],
  );

  useEffect(() => {
    void plan(orderIds, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function move(stopIndex: number, direction: -1 | 1) {
    if (!proposal) return;
    const target = stopIndex + direction;
    if (target < 0 || target >= proposal.stops.length) return;
    // Reordering is stop-level: swap the contiguous order-id blocks of the
    // two stops, then recompute costs for that exact manual sequence.
    const blocks = proposal.stops.map((stop) => stop.orders.map((order) => order.orderId));
    [blocks[stopIndex], blocks[target]] = [blocks[target]!, blocks[stopIndex]!];
    const next = blocks.flat();
    setIds(next);
    void plan(next, true);
  }

  function remove(orderId: string) {
    const next = ids.filter((id) => id !== orderId);
    if (!next.length) {
      router.push(`/delivery?date=${businessDate}`);
      return;
    }
    setIds(next);
    void plan(next, true);
  }

  const returnEta = useMemo(() => {
    if (!proposal || proposal.totalDurationSeconds == null) return null;
    const serviceSeconds = proposal.stops.length * 300;
    const end = new Date(
      new Date(proposal.generatedAt).getTime() +
        (proposal.totalDurationSeconds + serviceSeconds) * 1000,
    );
    return `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`;
  }, [proposal]);

  if (!orderIds.length) {
    return (
      <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        {vi.trips.noActiveTrip}
      </p>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3">
          <p className="text-sm font-medium text-destructive">{error}</p>
          <p className="mt-1 text-xs text-muted-foreground">{vi.trips.manualProviderNotice}</p>
          <Link
            href={`/delivery?date=${businessDate}`}
            className="mt-2 inline-block text-xs font-medium text-foreground underline"
          >
            ← {vi.trips.backToEdit}
          </Link>
        </div>
      ) : null}

      {loading && !proposal ? (
        <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {vi.common.loading}
        </p>
      ) : null}

      {proposal ? (
        <>
          {proposal.manualSequence || !proposal.optimized ? (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-800">
              {proposal.manualSequence
                ? vi.trips.manualSequenceLabel
                : vi.trips.manualProviderNotice}
            </p>
          ) : null}

          {proposal.warnings.length ? (
            <div className="rounded-lg border border-warning/50 bg-warning/10 px-4 py-2.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-warning-foreground">
                <TriangleAlert className="size-3.5" aria-hidden />
                {vi.trips.windowWarnings}
              </p>
              <ul className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-0.5 pl-5 text-xs text-foreground">
                {proposal.warnings.map((warning) => (
                  <li key={warning} className="list-disc">
                    {warning}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* fixed starting address — read-only, configured in Settings */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-success/40 bg-success/[0.06] px-4 py-2.5">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-success text-xs font-bold text-white">
              ★
            </span>
            <p className="min-w-0 flex-1 text-sm text-foreground">
              <span className="font-medium">{vi.trips.originLabel}: </span>
              <span>
                {displayLocationText({
                  text: proposal.origin.text,
                  formattedAddress: proposal.origin.formattedAddress,
                  googleMapsUrl: proposal.origin.googleMapsUrl,
                })}
              </span>
            </p>
            <Link
              href="/settings"
              className="shrink-0 text-xs font-medium text-muted-foreground underline outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {vi.trips.originSettingsLink}
            </Link>
          </div>

          {/* map */}
          <RouteMap proposal={proposal} />

          {/* summary strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              {
                label: vi.trips.totalDistance,
                value: formatDistance(proposal.totalDistanceMeters),
              },
              {
                label: vi.trips.totalDuration,
                value: formatDuration(proposal.totalDurationSeconds),
              },
              { label: vi.trips.estimatedReturn, value: returnEta ?? '—' },
              {
                label: vi.trips.toCollect,
                value: formatCents(proposal.totals.outstandingCents),
              },
            ].map((stat) => (
              <div key={stat.label} className="rounded-lg border border-border bg-card px-3 py-2">
                <p className="text-[11px] text-muted-foreground">{stat.label}</p>
                <p className="text-sm font-bold tabular-nums text-foreground">{stat.value}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {vi.trips.stopsCount(proposal.stops.length)} · {proposal.totals.orderCount}{' '}
            {vi.trips.ordersUnit} · {proposal.totals.trays}{' '}
            {vi.trips.traysCount} · {proposal.totals.individuals} {vi.trips.portionsCount} ·{' '}
            {vi.trips.collected} {formatCents(proposal.totals.collectedCents)}
            {proposal.optimized ? ` · ${vi.trips.optimizedLabel}` : ''} · {vi.trips.stopServiceNote}
          </p>

          {/* stops list */}
          <ol className="grid grid-cols-[minmax(0,1fr)] gap-2">
            {proposal.stops.map((stop, index) => (
              <li
                key={stop.locationKey}
                className="flex items-start gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
              >
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    {stop.etaLocal ? (
                      <span className="text-xs font-medium text-foreground tabular-nums">
                        ~{stop.etaLocal}
                      </span>
                    ) : null}
                    {stop.orders.length > 1 ? (
                      <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        {stop.orders.length} đơn cùng điểm
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 flex items-start gap-1 text-xs text-muted-foreground">
                    <MapPin className="mt-0.5 size-3 shrink-0" aria-hidden />
                    <span className="min-w-0">
                      {displayLocationText({
                        text: stop.addressText,
                        formattedAddress: stop.formattedAddress,
                        googleMapsUrl: stop.googleMapsUrl,
                      })}
                    </span>
                  </p>
                  {stop.orders.map((order) => (
                    <div key={order.orderId} className="mt-1.5 border-t border-border/50 pt-1.5">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-sm font-semibold text-foreground">
                          {order.customerName}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {order.orderNumber}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                        {order.windowStart ? (
                          <span className="tabular-nums text-muted-foreground">
                            {order.windowStart}
                            {order.windowEnd ? `–${order.windowEnd}` : ''}
                          </span>
                        ) : null}
                        <span className="text-muted-foreground">
                          {[
                            order.trays ? `${order.trays} ${vi.trips.traysCount}` : '',
                            order.individuals ? `${order.individuals} ${vi.trips.portionsCount}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        {order.unit ? (
                          <span className="text-muted-foreground">{order.unit}</span>
                        ) : null}
                        {order.balanceCents > 0 ? (
                          <span className="font-semibold text-warning tabular-nums">
                            {vi.delivery.collect} {formatCents(order.balanceCents)}
                          </span>
                        ) : (
                          <span className="font-medium text-success">{vi.delivery.paidInFull}</span>
                        )}
                        {order.allergyNotes.length ? (
                          <span className="flex items-center gap-1 font-medium text-destructive">
                            <TriangleAlert className="size-3" aria-hidden />
                            {order.allergyNotes.join(', ')}
                          </span>
                        ) : null}
                      </div>
                      {order.windowWarning ? (
                        <p className="mt-1 text-xs font-medium text-warning">{order.windowWarning}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <button
                    type="button"
                    aria-label={vi.trips.moveUp}
                    disabled={index === 0 || loading}
                    onClick={() => move(index, -1)}
                    className="rounded-md border border-border p-2.5 text-muted-foreground transition-colors hover:bg-accent disabled:opacity-30"
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={vi.trips.moveDown}
                    disabled={index === proposal.stops.length - 1 || loading}
                    onClick={() => move(index, 1)}
                    className="rounded-md border border-border p-2.5 text-muted-foreground transition-colors hover:bg-accent disabled:opacity-30"
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </button>
                  {stop.orders.length === 1 ? (
                    <button
                      type="button"
                      aria-label={vi.trips.removeFromTrip}
                      disabled={loading}
                      onClick={() => remove(stop.orders[0]!.orderId)}
                      className="rounded-md border border-border p-2.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>

          {startError ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">
              {startError}
            </p>
          ) : null}

          {/* actions */}
          <div className="sticky bottom-4 z-10 flex flex-col gap-2 rounded-lg border border-primary/40 bg-card p-3 shadow-lg md:bottom-4 sm:flex-row">
            <button
              type="button"
              disabled={loading}
              onClick={() => void plan(ids, true)}
              className="rounded-md border border-border px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
            >
              {vi.trips.recalculate}
            </button>
            <button
              type="button"
              disabled={pending || loading}
              onClick={() => {
                setStartError(null);
                startTransition(async () => {
                  const result = await startTripAction({
                    businessDate,
                    orderedIds: proposal.orderedIds,
                    routeMetadata: {
                      provider: proposal.provider,
                      optimized: proposal.optimized,
                      totalDistanceMeters: proposal.totalDistanceMeters,
                      totalDurationSeconds: proposal.totalDurationSeconds,
                      polyline: proposal.polyline,
                      manualOverride: proposal.manualSequence,
                    },
                    creationIdempotencyKey: idempotencyKey.current,
                  });
                  if (result.ok) {
                    router.push('/delivery/trip');
                  } else {
                    setStartError(result.error);
                  }
                });
              }}
              className="flex-1 rounded-md bg-primary px-4 py-3 text-base font-bold text-primary-foreground transition-colors disabled:opacity-40"
            >
              {pending ? vi.trips.startingTrip : vi.trips.confirmStart}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
