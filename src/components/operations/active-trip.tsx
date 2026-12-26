'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardCopy,
  Navigation,
  Phone,
  TriangleAlert,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatCents } from '@/lib/money';
import { formatPhone } from '@/lib/labels';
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

function CancelTrip({ trip }: { trip: ActiveTripData }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (trip.status !== 'active' && trip.status !== 'returning') return null;
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="text-xs font-medium text-amber-800 underline underline-offset-2 hover:text-amber-950"
      >
        {vi.trips.cancelTrip}
      </button>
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
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await cancelTripAction({
                tripId: trip.tripId,
                expectedVersion: trip.version,
              });
              if (!result.ok) setError(result.error ?? vi.common.genericError);
              else router.refresh();
            })
          }
          className="h-8 rounded-md bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
        >
          {vi.trips.cancelTripAction}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => setConfirming(false)}
          className="h-8 rounded-md border border-border bg-card px-3 text-xs font-medium"
        >
          {vi.common.cancel}
        </button>
      </div>
    </div>
  );
}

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
        completionKey.current = crypto.randomUUID();
      }
    });
  }

  // ---- returning state ---------------------------------------------------
  if (trip.status === 'returning') {
    return (
      <div className="grid gap-4">
        <div className="rounded-xl border-2 border-success bg-success/10 px-5 py-8 text-center">
          <p className="text-lg font-bold text-foreground">{vi.trips.allDelivered}</p>
          <a
            href={originNavigationUrl(trip.origin)}
            target="_blank"
            rel="noreferrer"
            className="mt-4 flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3.5 text-base font-bold text-primary-foreground"
          >
            <Navigation className="size-5" aria-hidden />
            {vi.trips.navigateHome}
          </a>
        </div>

        <StopHistoryList finished={finished} />

        {error ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}

        {endConfirm ? (
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-sm font-medium text-foreground">{vi.trips.endTripConfirm}</p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(() => endTripAction({ tripId: trip.tripId, expectedVersion: trip.version }))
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
            className="rounded-lg border-2 border-primary bg-card px-4 py-3.5 text-base font-bold text-primary"
          >
            {vi.trips.endTrip}
          </button>
        )}
        <CancelTrip trip={trip} />
      </div>
    );
  }

  if (!current) {
    return (
      <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        {vi.trips.noActiveTrip}
      </p>
    );
  }

  // ---- active driving interface ------------------------------------------
  return (
    <div className="grid gap-4">
      {/* progress bar */}
      <div className="rounded-lg border border-border bg-card px-4 py-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold text-foreground">
            {vi.trips.progress(deliveredCount + 1, sorted.length)}
          </p>

        </div>
        <div className="mt-2 flex gap-1">
          {sorted.map((stop) => (
            <span
              key={stop.stopId}
              className={cn(
                'h-1.5 flex-1 rounded-full',
                stop.status === 'delivered'
                  ? 'bg-success'
                  : stop.status === 'returned'
                    ? 'bg-destructive/50'
                    : stop.stopId === current.stopId
                      ? 'bg-primary'
                      : 'bg-muted',
              )}
            />
          ))}
        </div>
        <div className="mt-2">
          <CancelTrip trip={trip} />
        </div>
      </div>

      {error ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}

      {/* current stop card */}
      <article className="rounded-xl border-2 border-primary bg-card shadow-sm">
        <div className="border-b border-border px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className="text-lg font-bold text-foreground">{current.customerName}</h2>
            <span className="text-xs text-muted-foreground tabular-nums">
              {current.orderNumber}
            </span>
          </div>
          {current.requestedWindow ? (
            <p className="mt-0.5 text-xs font-medium text-foreground tabular-nums">
              {current.requestedWindow.startLocal}
              {current.requestedWindow.endLocal ? `–${current.requestedWindow.endLocal}` : ''}
            </p>
          ) : null}
        </div>

        <div className="grid gap-3 px-4 py-3">
          <div>
            <p className="text-sm font-medium leading-6 text-foreground">
              {current.formattedAddress ?? current.addressText}
              {current.unit ? ` · ${current.unit}` : ''}
            </p>
            {current.deliveryInstructions ? (
              <p className="mt-1 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs leading-5 text-foreground">
                {current.deliveryInstructions}
              </p>
            ) : null}
          </div>

          {/* items */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {vi.trips.itemsAtStop}
            </p>
            <ul className="mt-1 grid gap-1">
              {current.items.map((item, index) => (
                <li key={index} className="flex items-baseline gap-2 text-sm">
                  <span
                    className={cn(
                      'font-medium',
                      item.allergy ? 'text-destructive' : 'text-foreground',
                    )}
                  >
                    {item.name}
                  </span>
                  {item.note ? (
                    <span
                      className={cn(
                        'text-xs',
                        item.allergy ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {item.note}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {current.itemsSummary.allergyNotes.length ? (
              <p className="mt-1.5 flex items-center gap-1.5 rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs font-semibold text-destructive">
                <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                {current.itemsSummary.allergyNotes.join(', ')}
              </p>
            ) : null}
          </div>

          {/* money */}
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-sm">
            <span className="text-muted-foreground tabular-nums">
              {vi.common.total} {formatCents(current.totalCents)}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {vi.trips.collected} {formatCents(current.paidCents)}
            </span>
            {current.balanceCents > 0 ? (
              <span className="text-base font-bold text-warning tabular-nums">
                {vi.trips.amountDueAtStop}: {formatCents(current.balanceCents)}
              </span>
            ) : (
              <span className="font-semibold text-success">{vi.delivery.paidInFull}</span>
            )}
          </div>

          {/* contact actions */}
          <div className="grid grid-cols-2 gap-2">
            <a
              href={navigationUrl(current)}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3.5 text-base font-bold text-primary-foreground"
            >
              <Navigation className="size-5" aria-hidden />
              {vi.trips.navigate}
            </a>
            <a
              href={`tel:${current.customerPhone}`}
              className="flex items-center justify-center gap-2 rounded-lg border-2 border-primary bg-card px-4 py-3.5 text-base font-bold text-primary"
            >
              <Phone className="size-5" aria-hidden />
              {vi.trips.callCustomer}
            </a>
          </div>
          <p className="text-center text-xs text-muted-foreground tabular-nums">
            {formatPhone(current.customerPhone)}
          </p>

          {/* arrival message */}
          <div className="rounded-md border border-border bg-muted/30 px-3 py-2">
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
            <p className="mt-1 text-xs leading-5 text-foreground">{arrivalMessage}</p>
          </div>

          {/* confirm delivery */}
          {!sheetOpen ? (
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="rounded-lg bg-success px-4 py-4 text-lg font-bold text-white shadow-sm"
            >
              {vi.trips.confirmDelivered}
            </button>
          ) : (
            <div className="grid gap-2 rounded-lg border-2 border-success bg-success/5 p-3">
              {current.balanceCents <= 0 ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    confirmDeliveryWith('none');
                  }}
                  className="rounded-md bg-success px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                >
                  {vi.trips.alreadyPaid} — {vi.trips.confirmDelivered}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => confirmDeliveryWith('full')}
                    className="rounded-md bg-success px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {vi.trips.collectFull} — {formatCents(current.balanceCents)}
                  </button>
                  <div className="grid grid-cols-[1fr_auto] gap-2">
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
                    className="rounded-md border border-warning bg-warning/10 px-4 py-3 text-sm font-semibold text-warning-foreground disabled:opacity-50"
                  >
                    {vi.trips.deliverUnpaid}
                  </button>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">Phương thức:</span>
                    {(['cash', 'zelle', 'venmo', 'other'] as const).map((candidate) => (
                      <button
                        key={candidate}
                        type="button"
                        onClick={() => setMethod(candidate)}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                          method === candidate
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border text-muted-foreground',
                        )}
                      >
                        {vi.methods[candidate]}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="text-xs font-medium text-muted-foreground underline"
              >
                {vi.common.cancel}
              </button>
            </div>
          )}

          {/* exceptions */}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => setExceptionOpen(exceptionOpen === 'skip' ? null : 'skip')}
              className="flex-1 rounded-md border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent"
            >
              {vi.trips.skip}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setExceptionOpen(exceptionOpen === 'return' ? null : 'return')}
              className="flex-1 rounded-md border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent"
            >
              {vi.trips.returnOrder}
            </button>
          </div>

          {exceptionOpen ? (
            <div className="grid gap-2 rounded-lg border border-warning/60 bg-warning/5 p-3">
              <div className="flex gap-1.5">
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
        </div>
      </article>

      {/* upcoming stops */}
      {upcoming.length ? (
        <section className="rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <h3 className="text-sm font-semibold text-foreground">{vi.trips.nextStops}</h3>
            <div className="flex gap-1.5">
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
                    reoptimizeTripAction({ tripId: trip.tripId, expectedVersion: trip.version }),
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
                    {stop.formattedAddress ?? stop.addressText}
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
        </section>
      ) : null}

      <StopHistoryList finished={finished} />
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
              <span className="text-sm font-medium text-foreground">{stop.customerName}</span>
              <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                {stop.orderNumber}
                {stop.completedAt
                  ? ` · ${new Date(stop.completedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
              </span>
              {stop.exceptionReason ? (
                <p className="text-xs text-muted-foreground">{stop.exceptionReason}</p>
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
