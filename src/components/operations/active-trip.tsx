'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ClipboardCopy,
  Navigation,
  Phone,
  TriangleAlert,
  X,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatCents } from '@/lib/money';
import { formatPhone } from '@/lib/labels';
import { displayLocationText } from '@/lib/location-display';
import { vi } from '@/lib/vi';
import {
  completeStopAction,
  cancelTripAction,
  endTripAction,
  reorderStopsAction,
  reoptimizeTripAction,
  resumeStopAction,
  returnStopAction,
  skipStopAction,
} from '@/server/actions/operations';

export type ActiveTripData = {
  tripId: string;
  tripNumber: string;
  status: 'active' | 'returning' | 'closed' | 'canceled';
  version: number;
  businessDate: string;
  startedAt: string;
  origin: {
    text: string;
    formattedAddress?: string;
    lat?: number;
    lng?: number;
    googleMapsUrl?: string;
  };
  stops: StopData[];
};

type StopData = {
  stopId: string;
  orderId: string;
  sequence: number;
  status: 'pending' | 'delivered' | 'skipped' | 'returned' | 'canceled';
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  addressText: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  lat?: number;
  lng?: number;
  unit?: string;
  deliveryInstructions: string;
  itemsSummary: {
    trays: number;
    individuals: number;
    allergyNotes: string[];
    customNotes: string[];
  };
  items: Array<{ name: string; note: string; allergy: boolean }>;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  requestedWindow?: { startLocal: string; endLocal: string };
  exceptionType?: string;
  exceptionReason?: string;
  completedAt?: string;
};

function navigationUrl(stop: {
  lat?: number;
  lng?: number;
  googleMapsUrl?: string;
  formattedAddress?: string;
  addressText: string;
}): string {
  if (stop.lat != null && stop.lng != null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}`;
  }
  const destination = encodeURIComponent(stop.formattedAddress ?? stop.addressText);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

function originNavigationUrl(origin: ActiveTripData['origin']): string {
  if (origin.lat != null && origin.lng != null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${origin.lat},${origin.lng}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    origin.formattedAddress ?? origin.text,
  )}`;
}

type PaymentMode = 'none' | 'full' | 'partial' | 'unpaid';

export function ActiveTrip({ trip }: { trip: ActiveTripData }) {
  const router = useRouter();
  const [partialAmount, setPartialAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'zelle' | 'venmo' | 'other'>('cash');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [exceptionOpen, setExceptionOpen] = useState<'skip' | 'return' | null>(null);
  const [exceptionReason, setExceptionReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [endConfirm, setEndConfirm] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [upcomingOpen, setUpcomingOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const completionKey = useRef(crypto.randomUUID());

  // Poll for cross-device state — payment entries from other devices must
  // appear in the balance at the stop without manual refresh.
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(timer);
  }, [router]);

  const sorted = [...trip.stops].sort((a, b) => a.sequence - b.sequence);
  const deliveredCount = sorted.filter((stop) => stop.status === 'delivered').length;
  const resolvable = sorted.filter(
    (stop) => stop.status === 'pending' || stop.status === 'skipped',
  );
  const current = sorted.find((stop) => stop.status === 'pending') ?? null;
  const upcoming = resolvable.filter((stop) => stop !== current);
  const finished = sorted.filter(
    (stop) => stop.status === 'delivered' || stop.status === 'returned',
  );

  const arrivalMessage = current
    ? `Chào ${current.customerName}, cháu là người giao bánh căn của Cô My. Khoảng vài phút nữa cháu đến. Cảm ơn cô/chú ạ!`
    : '';

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) setError(result.error ?? vi.common.genericError);
      else {
        setSheetOpen(false);
        setExceptionOpen(null);
        setExceptionReason('');
        setPartialAmount('');
        setCancelConfirm(false);
        completionKey.current = crypto.randomUUID();
      }
    });
  }

  const header = (
    <div className="shrink-0 border-b border-border bg-card pt-[env(safe-area-inset-top)]">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <Link
          href="/delivery"
          className="flex h-9 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {vi.trips.exitDriverMode}
        </Link>
        <div className="min-w-0 flex-1 text-center">
          <p className="text-sm font-bold text-foreground tabular-nums">
            {trip.status === 'returning'
              ? vi.trips.allDelivered
              : vi.trips.progress(
                  current ? deliveredCount + 1 : deliveredCount,
                  sorted.filter((s) => s.status !== 'canceled').length,
                )}
          </p>
        </div>
        <span className="w-16 shrink-0" aria-hidden />
      </div>
      <div className="flex gap-1 px-3 pb-2">
        {sorted
          .filter((s) => s.status !== 'canceled')
          .map((stop) => (
            <span
              key={stop.stopId}
              className={cn(
                'h-1.5 flex-1 rounded-full',
                stop.status === 'delivered'
                  ? 'bg-success'
                  : stop.status === 'returned'
                    ? 'bg-destructive/50'
                    : current && stop.stopId === current.stopId
                      ? 'bg-primary'
                      : 'bg-muted',
              )}
            />
          ))}
      </div>
    </div>
  );

  // ---- returning / completion mode ---------------------------------------
  if (trip.status === 'returning') {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        {header}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto grid w-full max-w-xl grid-cols-[minmax(0,1fr)] gap-4">
            <div className="rounded-xl border-2 border-success bg-success/10 px-5 py-5 text-center">
              <p className="text-lg font-bold text-foreground">{vi.trips.allDelivered}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {vi.trips.stopsDelivered}: {deliveredCount}/
                {sorted.filter((s) => s.status !== 'canceled').length}
                {finished.some((s) => s.status === 'returned')
                  ? ` · ${vi.trips.returned}: ${finished.filter((s) => s.status === 'returned').length}`
                  : ''}
              </p>
            </div>

            {error ? (
              <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">
                {error}
              </p>
            ) : null}

            <StopHistoryList finished={finished} />

            <CancelTripBlock
              trip={trip}
              confirming={cancelConfirm}
              setConfirming={setCancelConfirm}
              pending={pending}
              error={error}
              onCancel={() =>
                run(() => cancelTripAction({ tripId: trip.tripId, expectedVersion: trip.version }))
              }
            />
          </div>
        </div>

        {/* completion actions — always accessible without scrolling */}
        <div className="shrink-0 border-t border-border bg-card px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div className="mx-auto grid w-full max-w-xl grid-cols-[minmax(0,1fr)] gap-2">
            <a
              href={originNavigationUrl(trip.origin)}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-lg border-2 border-primary bg-card px-4 py-3 text-base font-bold text-primary"
            >
              <Navigation className="size-5" aria-hidden />
              {vi.trips.navigateHome}
            </a>
            {endConfirm ? (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-2 rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-center text-sm font-medium text-foreground">
                  {vi.trips.endTripConfirm}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      run(() =>
                        endTripAction({ tripId: trip.tripId, expectedVersion: trip.version }),
                      )
                    }
                    className="flex-1 rounded-md bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:opacity-50"
                  >
                    {vi.trips.endTrip}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEndConfirm(false)}
                    className="rounded-md border border-border px-4 py-3 text-sm font-medium"
                  >
                    {vi.common.cancel}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEndConfirm(true)}
                className="rounded-lg bg-primary px-4 py-3.5 text-base font-bold text-primary-foreground shadow-sm"
              >
                {vi.trips.endTrip}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!current) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        {header}
        <div className="grid grid-cols-[minmax(0,1fr)] flex-1 place-items-center px-4">
          <div className="text-center">
            <p className="text-sm text-muted-foreground">{vi.trips.noActiveTrip}</p>
            <Link
              href="/delivery"
              className="mt-3 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              {vi.trips.backToApp}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ---- active driving interface ------------------------------------------
  const displayAddress = displayLocationText({
    text: current.addressText,
    formattedAddress: current.formattedAddress,
    googleMapsUrl: current.googleMapsUrl,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {header}

      {/* Flexible content region — scrolls independently; keyed by stop so
          each new customer starts at the top. */}
      <div key={current.stopId} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div className="mx-auto grid w-full max-w-xl grid-cols-[minmax(0,1fr)] gap-3 pb-2">
          {error ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          {/* customer + address */}
          <section>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="text-xl font-bold break-words text-foreground">
                {current.customerName}
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                #{current.orderNumber.split('-').pop()}
              </span>
            </div>
            {current.requestedWindow ? (
              <p className="mt-0.5 text-sm font-medium text-foreground tabular-nums">
                {vi.trips.windowLabel}: {current.requestedWindow.startLocal}
                {current.requestedWindow.endLocal ? `–${current.requestedWindow.endLocal}` : ''}
              </p>
            ) : null}
            <p className="mt-1.5 text-base font-medium leading-6 break-words text-foreground">
              {displayAddress}
              {current.unit ? ` · ${current.unit}` : ''}
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
              {formatPhone(current.customerPhone)}
            </p>
            {current.deliveryInstructions ? (
              <p className="mt-2 rounded-md bg-muted/60 px-3 py-2 text-sm leading-6 break-words text-foreground">
                {current.deliveryInstructions}
              </p>
            ) : null}
          </section>

          {/* allergy warnings — never truncated */}
          {current.itemsSummary.allergyNotes.length ? (
            <p className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm font-semibold break-words text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{current.itemsSummary.allergyNotes.join(', ')}</span>
            </p>
          ) : null}

          {/* items — full detail, wraps freely */}
          <section className="rounded-lg border border-border bg-card px-3.5 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {vi.trips.itemsAtStop}
            </p>
            <ul className="mt-1.5 grid grid-cols-[minmax(0,1fr)] gap-1.5">
              {current.items.map((item, index) => (
                <li key={index} className="flex items-baseline gap-2 text-sm">
                  <span
                    className={cn(
                      'font-medium break-words',
                      item.allergy ? 'text-destructive' : 'text-foreground',
                    )}
                  >
                    {item.name}
                  </span>
                  {item.note ? (
                    <span
                      className={cn(
                        'text-xs break-words',
                        item.allergy ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {item.note}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          {/* arrival message */}
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {vi.trips.arrivalMessageLabel}
              </p>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(arrivalMessage).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  });
                }}
                className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                {copied ? (
                  <Check className="size-3.5 text-success" aria-hidden />
                ) : (
                  <ClipboardCopy className="size-3.5" aria-hidden />
                )}
                {copied ? vi.trips.copied : vi.trips.copyMessage}
              </button>
            </div>
            <p className="mt-1 text-xs leading-5 break-words text-foreground">{arrivalMessage}</p>
          </div>

          {/* exceptions */}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => setExceptionOpen(exceptionOpen === 'skip' ? null : 'skip')}
              className="flex-1 rounded-md border border-border bg-card px-3 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent"
            >
              {vi.trips.skip}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setExceptionOpen(exceptionOpen === 'return' ? null : 'return')}
              className="flex-1 rounded-md border border-border bg-card px-3 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent"
            >
              {vi.trips.returnOrder}
            </button>
          </div>

          {exceptionOpen ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2 rounded-lg border border-warning/60 bg-warning/5 p-3">
              <div className="flex flex-wrap gap-1.5">
                {[vi.trips.customerUnavailable, vi.trips.incorrectAddress].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setExceptionReason(preset)}
                    className={cn(
                      'rounded-md border px-2 py-1 text-xs font-medium',
                      exceptionReason === preset
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border text-muted-foreground',
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={exceptionReason}
                onChange={(event) => setExceptionReason(event.target.value)}
                placeholder={vi.trips.exceptionReasonPlaceholder}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button
                type="button"
                disabled={pending || (exceptionOpen === 'return' && !exceptionReason.trim())}
                onClick={() =>
                  run(() =>
                    exceptionOpen === 'skip'
                      ? skipStopAction({
                          tripId: trip.tripId,
                          stopId: current.stopId,
                          expectedVersion: trip.version,
                          reason: exceptionReason.trim(),
                        })
                      : returnStopAction({
                          tripId: trip.tripId,
                          stopId: current.stopId,
                          expectedVersion: trip.version,
                          reason: exceptionReason.trim(),
                          exceptionType: exceptionReason.includes(vi.trips.incorrectAddress)
                            ? 'incorrect_address'
                            : 'returned',
                        }),
                  )
                }
                className="rounded-md bg-warning px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {exceptionOpen === 'skip' ? vi.trips.skip : vi.trips.returnOrder}
              </button>
            </div>
          ) : null}

          {/* upcoming stops — collapsed by default so the current stop and
              primary actions dominate the viewport; expandable for reordering */}
          {upcoming.length ? (
            <section className="rounded-lg border border-border bg-card">
              <button
                type="button"
                onClick={() => setUpcomingOpen(!upcomingOpen)}
                aria-expanded={upcomingOpen}
                className="flex w-full items-center justify-between gap-2 border-b border-border px-4 py-3 text-left"
              >
                <h3 className="text-sm font-semibold text-foreground">
                  {vi.trips.nextStops} ({upcoming.length})
                </h3>
                <ChevronDown
                  className={cn(
                    'size-4 text-muted-foreground transition-transform',
                    upcomingOpen ? 'rotate-180' : '',
                  )}
                  aria-hidden
                />
              </button>
              {upcomingOpen ? (
                <>
                  <div className="flex flex-wrap items-center justify-end gap-2 border-b border-border px-4 py-2.5">
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setReordering(!reordering)}
                        className={cn(
                          'rounded-md border px-2 py-1 text-xs font-medium',
                          reordering
                            ? 'border-primary text-primary'
                            : 'border-border text-muted-foreground',
                        )}
                      >
                        {vi.trips.reorderStops}
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          run(() =>
                            reoptimizeTripAction({
                              tripId: trip.tripId,
                              expectedVersion: trip.version,
                            }),
                          )
                        }
                        className="rounded-md border border-border px-2 py-1 text-xs font-medium text-muted-foreground disabled:opacity-50"
                      >
                        {vi.trips.reoptimize}
                      </button>
                    </div>
                  </div>
                  <ul>
                    {upcoming.map((stop, index) => (
                      <li
                        key={stop.stopId}
                        className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5 last:border-0"
                      >
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground">
                          {resolvable.indexOf(stop) + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="truncate text-sm font-medium text-foreground">
                              {stop.customerName}
                            </span>
                            {stop.status === 'skipped' ? (
                              <span className="rounded-full bg-warning/20 px-1.5 py-0.5 text-[10px] font-semibold text-warning-foreground">
                                {vi.trips.skipped}
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {displayLocationText({
                              text: stop.addressText,
                              formattedAddress: stop.formattedAddress,
                              googleMapsUrl: stop.googleMapsUrl,
                            })}
                            {stop.exceptionReason ? ` — ${stop.exceptionReason}` : ''}
                          </p>
                        </div>
                        {stop.status === 'skipped' ? (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() =>
                              run(() =>
                                resumeStopAction({
                                  tripId: trip.tripId,
                                  stopId: stop.stopId,
                                  expectedVersion: trip.version,
                                }),
                              )
                            }
                            className="shrink-0 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground disabled:opacity-50"
                          >
                            {vi.trips.resume}
                          </button>
                        ) : null}
                        {reordering && stop.status === 'pending' ? (
                          <span className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              aria-label={vi.trips.moveUp}
                              disabled={pending || index === 0}
                              onClick={() => moveStop(stop, -1)}
                              className="rounded-md border border-border p-1 text-muted-foreground disabled:opacity-30"
                            >
                              <ArrowUp className="size-4" aria-hidden />
                            </button>
                            <button
                              type="button"
                              aria-label={vi.trips.moveDown}
                              disabled={pending || index === upcoming.length - 1}
                              onClick={() => moveStop(stop, 1)}
                              className="rounded-md border border-border p-1 text-muted-foreground disabled:opacity-30"
                            >
                              <ArrowDown className="size-4" aria-hidden />
                            </button>
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </section>
          ) : null}

          <StopHistoryList finished={finished} />

          <CancelTripBlock
            trip={trip}
            confirming={cancelConfirm}
            setConfirming={setCancelConfirm}
            pending={pending}
            error={null}
            onCancel={() =>
              run(() => cancelTripAction({ tripId: trip.tripId, expectedVersion: trip.version }))
            }
          />
        </div>
      </div>

      {/* Always-accessible action region — navigation, calling, outstanding
          balance and the primary confirmation never scroll away. */}
      <div className="shrink-0 border-t border-border bg-card px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto grid w-full max-w-xl grid-cols-[minmax(0,1fr)] gap-2">
          <div className="grid grid-cols-2 gap-2">
            <a
              href={navigationUrl(current)}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground"
            >
              <Navigation className="size-5" aria-hidden />
              {vi.trips.navigate}
            </a>
            <a
              href={`tel:${current.customerPhone}`}
              className="flex h-11 items-center justify-center gap-2 rounded-lg border-2 border-primary bg-card px-3 text-sm font-bold text-primary"
            >
              <Phone className="size-5" aria-hidden />
              {vi.trips.callCustomer}
            </a>
          </div>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="flex h-13 items-center justify-between gap-3 rounded-lg bg-success px-4 py-3 text-white shadow-sm"
          >
            <span className="text-base font-bold">{vi.trips.confirmDelivered}</span>
            {current.balanceCents > 0 ? (
              <span className="text-sm font-semibold tabular-nums">
                {vi.trips.paymentAmountDue} {formatCents(current.balanceCents)}
              </span>
            ) : (
              <span className="text-sm font-medium">{vi.delivery.paidInFull}</span>
            )}
          </button>
        </div>
      </div>

      {/* Payment confirmation bottom sheet */}
      {sheetOpen ? (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <button
            type="button"
            aria-label={vi.common.cancel}
            onClick={() => setSheetOpen(false)}
            className="absolute inset-0 bg-black/40"
          />
          <div className="relative flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-border bg-card shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <p className="text-base font-bold text-foreground">{vi.trips.paymentSheetTitle}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {current.customerName} · #{current.orderNumber.split('-').pop()}
                </p>
              </div>
              <button
                type="button"
                aria-label={vi.common.cancel}
                onClick={() => setSheetOpen(false)}
                className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3 pb-2">
                {/* amounts */}
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-sm">
                  <span className="text-muted-foreground tabular-nums">
                    {vi.common.total} {formatCents(current.totalCents)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {vi.trips.collected} {formatCents(current.paidCents)}
                  </span>
                  {current.balanceCents > 0 ? (
                    <span className="text-base font-bold text-warning tabular-nums">
                      {vi.trips.paymentAmountDue}: {formatCents(current.balanceCents)}
                    </span>
                  ) : (
                    <span className="font-semibold text-success">{vi.delivery.paidInFull}</span>
                  )}
                </div>

                {current.balanceCents > 0 ? (
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
                      {vi.trips.paymentMethodLabel}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(['cash', 'zelle', 'venmo', 'other'] as const).map((candidate) => (
                        <button
                          key={candidate}
                          type="button"
                          onClick={() => setMethod(candidate)}
                          className={cn(
                            'rounded-md border px-3 py-1.5 text-sm font-medium transition-colors',
                            method === candidate
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border text-muted-foreground',
                          )}
                        >
                          {vi.methods[candidate]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {current.balanceCents <= 0 ? null : (
                  <>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={partialAmount}
                        onChange={(event) => setPartialAmount(event.target.value)}
                        placeholder={vi.trips.partialAmountPlaceholder}
                        className="rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <button
                        type="button"
                        disabled={pending || !parseFloat(partialAmount.replace(',', '.'))}
                        onClick={() => confirmDeliveryWith('partial')}
                        className="rounded-md border border-border bg-card px-3 py-2.5 text-sm font-medium disabled:opacity-40"
                      >
                        {vi.trips.collectPartial}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => confirmDeliveryWith('unpaid')}
                      className="rounded-lg border border-warning bg-warning/10 px-4 py-3 text-sm font-semibold text-warning-foreground disabled:opacity-50"
                    >
                      {vi.trips.deliverUnpaid}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* primary confirmation — pinned outside the scroll region so it
                stays reachable even when the keyboard shrinks the viewport */}
            <div className="shrink-0 border-t border-border px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]">
              {current.balanceCents <= 0 ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => confirmDeliveryWith('none')}
                  className="w-full rounded-lg bg-success px-4 py-3.5 text-base font-bold text-white disabled:opacity-50"
                >
                  {vi.trips.alreadyPaid} — {vi.trips.confirmPaymentAction}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => confirmDeliveryWith('full')}
                  className="w-full rounded-lg bg-success px-4 py-3.5 text-base font-bold text-white disabled:opacity-50"
                >
                  {vi.trips.collectFull} — {formatCents(current.balanceCents)}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );

  function confirmDeliveryWith(mode: PaymentMode) {
    if (!current) return;
    const payment =
      mode === 'full'
        ? { amountCents: Math.max(current.balanceCents, 0), method }
        : mode === 'partial'
          ? {
              amountCents: Math.round(parseFloat(partialAmount.replace(',', '.')) * 100) || 0,
              method,
            }
          : undefined;
    const confirmUnpaid =
      mode === 'unpaid' ||
      (mode === 'partial' && payment != null && payment.amountCents < current.balanceCents) ||
      (mode === 'none' && current.balanceCents > 0);
    run(() =>
      completeStopAction({
        tripId: trip.tripId,
        stopId: current.stopId,
        expectedVersion: trip.version,
        idempotencyKey: completionKey.current,
        payment: payment && payment.amountCents > 0 ? payment : undefined,
        confirmUnpaid,
      }),
    );
  }

  function moveStop(stop: StopData, direction: -1 | 1) {
    // Server validation requires every unresolved stop (pending + skipped)
    // exactly once — skipped stops keep their relative positions.
    const resolvableIds = sorted
      .filter((s) => s.status === 'pending' || s.status === 'skipped')
      .map((s) => s.stopId);
    const movable = sorted.filter((s) => s.status === 'pending').map((s) => s.stopId);
    const index = movable.indexOf(stop.stopId);
    const target = index + direction;
    if (target < 0 || target >= movable.length) return;
    [movable[index], movable[target]] = [movable[target]!, movable[index]!];
    // Rebuild the full sequence: positions held by pending stops are filled
    // in the new movable order; skipped stops keep their slots.
    const queue = [...movable];
    const ids = resolvableIds.map((id) => (movable.includes(id) ? (queue.shift() ?? id) : id));
    run(() =>
      reorderStopsAction({
        tripId: trip.tripId,
        expectedVersion: trip.version,
        orderedStopIds: ids,
      }),
    );
  }
}

function CancelTripBlock({
  trip,
  confirming,
  setConfirming,
  pending,
  error,
  onCancel,
}: {
  trip: ActiveTripData;
  confirming: boolean;
  setConfirming: (value: boolean) => void;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
}) {
  if (trip.status !== 'active' && trip.status !== 'returning') return null;
  if (!confirming) {
    return (
      <div className="pb-2 text-center">
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="text-xs font-medium text-amber-800 underline underline-offset-2 hover:text-amber-950"
        >
          {vi.trips.cancelTrip}
        </button>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-amber-300/70 bg-amber-50 p-3">
      <p className="text-xs font-medium text-amber-900">{vi.trips.cancelTripConfirm}</p>
      {error ? <p className="mt-1 text-xs font-medium text-destructive">{error}</p> : null}
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={onCancel}
          className="h-9 rounded-md bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
        >
          {vi.trips.cancelTripAction}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => setConfirming(false)}
          className="h-9 rounded-md border border-border bg-card px-3 text-xs font-medium"
        >
          {vi.common.cancel}
        </button>
      </div>
    </div>
  );
}

function StopHistoryList({ finished }: { finished: StopData[] }) {
  if (!finished.length) return null;
  return (
    <section className="rounded-lg border border-border bg-card">
      <h3 className="border-b border-border px-4 py-2.5 text-sm font-semibold text-foreground">
        {vi.trips.deliveredSection}
      </h3>
      <ul>
        {finished.map((stop) => (
          <li
            key={stop.stopId}
            className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5 last:border-0"
          >
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white',
                stop.status === 'delivered' ? 'bg-success' : 'bg-destructive/70',
              )}
            >
              {stop.status === 'delivered' ? '✓' : '↩'}
            </span>
            <div className="min-w-0 flex-1">
              <span className="text-sm font-medium break-words text-foreground">
                {stop.customerName}
              </span>
              <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                #{stop.orderNumber.split('-').pop()}
                {stop.completedAt
                  ? ` · ${new Date(stop.completedAt).toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'America/Chicago',
                    })}`
                  : ''}
              </span>
              {stop.exceptionReason ? (
                <p className="text-xs break-words text-muted-foreground">{stop.exceptionReason}</p>
              ) : null}
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">
              {stop.status === 'delivered' ? vi.trips.delivered : vi.trips.returned}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
