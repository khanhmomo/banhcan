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
  const [altOriginOpen, setAltOriginOpen] = useState(false);
  const [altOrigin, setAltOrigin] = useState('');
  const [pending, startTransition] = useTransition();
  const idempotencyKey = useRef(crypto.randomUUID());
  const planningRef = useRef(false);

  const plan = useCallback(
    async (orderedIds: string[], respectOrder: boolean, originText = '') => {
      if (planningRef.current) return;
      planningRef.current = true;
      setLoading(true);
      setError(null);
      try {
        const result = await planTripAction({
          businessDate,
          orderIds: orderedIds,
          manualOrder: respectOrder ? orderedIds : undefined,
          originText,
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

  function move(index: number, direction: -1 | 1) {
    if (!proposal) return;
    const next = [...ids];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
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
            {vi.trips.stopsCount(proposal.stops.length)} · {proposal.totals.trays}{' '}
            {vi.trips.traysCount} · {proposal.totals.individuals} {vi.trips.portionsCount} ·{' '}
            {vi.trips.collected} {formatCents(proposal.totals.collectedCents)}
            {proposal.optimized ? ` · ${vi.trips.optimizedLabel}` : ''} · {vi.trips.stopServiceNote}
          </p>

          {/* stops list */}
          <ol className="grid grid-cols-[minmax(0,1fr)] gap-2">
            {proposal.stops.map((stop, index) => (
              <li
                key={stop.orderId}
                className="flex items-start gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
              >
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-semibold text-foreground">
                      {stop.customerName}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {stop.orderNumber}
                    </span>
                    {stop.etaLocal ? (
                      <span className="text-xs font-medium text-foreground tabular-nums">
                        ~{stop.etaLocal}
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
                      {stop.unit ? ` · ${stop.unit}` : ''}
                    </span>
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    {stop.windowStart ? (
                      <span className="tabular-nums text-muted-foreground">
                        {stop.windowStart}
                        {stop.windowEnd ? `–${stop.windowEnd}` : ''}
                      </span>
                    ) : null}
                    <span className="text-muted-foreground">
                      {[
                        stop.trays ? `${stop.trays} ${vi.trips.traysCount}` : '',
                        stop.individuals ? `${stop.individuals} ${vi.trips.portionsCount}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {stop.balanceCents > 0 ? (
                      <span className="font-semibold text-warning tabular-nums">
                        {vi.delivery.collect} {formatCents(stop.balanceCents)}
                      </span>
                    ) : (
                      <span className="font-medium text-success">{vi.delivery.paidInFull}</span>
                    )}
                    {stop.allergyNotes.length ? (
                      <span className="flex items-center gap-1 font-medium text-destructive">
                        <TriangleAlert className="size-3" aria-hidden />
                        {stop.allergyNotes.join(', ')}
                      </span>
                    ) : null}
                  </div>
                  {stop.windowWarning ? (
                    <p className="mt-1 text-xs font-medium text-warning">{stop.windowWarning}</p>
                  ) : null}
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
                  <button
                    type="button"
                    aria-label={vi.trips.removeFromTrip}
                    disabled={loading}
                    onClick={() => remove(stop.orderId)}
                    className="rounded-md border border-border p-2.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
              </li>
            ))}
          </ol>

          {startError ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">
              {startError}
            </p>
          ) : null}

          {/* alternative starting location */}
          <div className="rounded-lg border border-border bg-card px-4 py-2.5">
            <button
              type="button"
              onClick={() => setAltOriginOpen(!altOriginOpen)}
              className="text-xs font-medium text-muted-foreground underline"
            >
              {vi.trips.altOriginLabel}
            </button>
            {altOriginOpen ? (
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={altOrigin}
                  onChange={(event) => setAltOrigin(event.target.value)}
                  placeholder={vi.trips.altOriginPlaceholder}
                  className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <button
                  type="button"
                  disabled={loading || !altOrigin.trim()}
                  onClick={() => void plan(ids, true, altOrigin.trim())}
                  className="rounded-md border border-border px-3 py-2 text-sm font-medium disabled:opacity-40"
                >
                  {vi.trips.altOriginApply}
                </button>
              </div>
            ) : null}
          </div>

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
                    origin: proposal.origin,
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
