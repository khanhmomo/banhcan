'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  Clock,
  Navigation,
  Phone,
  TriangleAlert,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatCents } from '@/lib/money';
import { displayLocationText } from '@/lib/location-display';
import { vi } from '@/lib/vi';
import {
  completeStopOrderAction,
  deferStopOrdersAction,
  cancelTripAction,
  endTripAction,
  reorderStopsAction,
  reoptimizeTripAction,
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

export type StopOrderData = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  unit?: string;
  deliveryInstructions: string;
  itemsSummary: {
    lines?: Array<{ name: string; quantity: number }>;
    unitCount?: number;
    // Legacy trip snapshots carry aggregate counts instead of lines.
    trays?: number;
    individuals?: number;
    allergyNotes: string[];
    customNotes: string[];
  };
  items: Array<{ name: string; note: string; allergy: boolean }>;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  deliveryTimeLocal?: string;
  requestedWindow?: { startLocal: string; endLocal: string };
  status: 'pending' | 'delivered' | 'deferred' | 'returned' | 'canceled';
  outcome?: 'delivered_paid' | 'delivered_unpaid';
  exceptionType?: string;
  exceptionReason?: string;
  completedAt?: string;
};

export type StopData = {
  stopId: string;
  sequence: number;
  locationKey: string;
  addressText: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  lat?: number;
  lng?: number;
  orders: StopOrderData[];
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

function stopPending(stop: StopData) {
  return stop.orders.filter((order) => order.status === 'pending');
}

function shortOrderId(orderNumber: string) {
  return `#${orderNumber.split('-').pop()}`;
}

type ConfirmState =
  | { kind: 'paid'; orderId: string; key: string; method: 'cash' | 'zelle' }
  | { kind: 'unpaid'; orderId: string; key: string }
  | { kind: 'defer'; orderIds: string[]; key: string }
  | null;

export function ActiveTrip({ trip }: { trip: ActiveTripData }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [reordering, setReordering] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const sortedStops = useMemo(
    () => [...trip.stops].sort((a, b) => a.sequence - b.sequence),
    [trip.stops],
  );
  const allOrders = sortedStops.flatMap((stop) => stop.orders);
  const deliveredCount = allOrders.filter((order) => order.status === 'delivered').length;
  const totalOrders = allOrders.length;
  const currentStop = sortedStops.find((stop) => stopPending(stop).length > 0);
  const currentIndex = currentStop ? sortedStops.indexOf(currentStop) : -1;
  const upcomingStops = sortedStops.filter(
    (stop) => stop !== currentStop && stopPending(stop).length > 0,
  );
  const finishedStops = sortedStops.filter((stop) => stopPending(stop).length === 0);

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.error ?? 'Có lỗi xảy ra');
      } else {
        setConfirm(null);
      }
      router.refresh();
    });
  }

  function completeOrder(
    stop: StopData,
    order: StopOrderData,
    outcome: 'delivered_paid' | 'delivered_unpaid',
    method?: 'cash' | 'zelle',
    key?: string,
    tipCents?: number,
    tipMethod?: 'cash' | 'zelle',
  ) {
    run(() =>
      completeStopOrderAction({
        tripId: trip.tripId,
        stopId: stop.stopId,
        orderId: order.orderId,
        outcome,
        paymentMethod: method,
        tipCents,
        tipMethod,
        expectedVersion: trip.version,
        idempotencyKey: key ?? crypto.randomUUID(),
      }),
    );
  }

  function deferOrders(stop: StopData, orderIds: string[]) {
    run(() =>
      deferStopOrdersAction({
        tripId: trip.tripId,
        stopId: stop.stopId,
        orderIds,
        expectedVersion: trip.version,
      }),
    );
  }

  function moveStop(stop: StopData, direction: -1 | 1) {
    const movable = sortedStops.filter((candidate) => stopPending(candidate).length > 0);
    const index = movable.findIndex((candidate) => candidate.stopId === stop.stopId);
    const swapWith = movable[index + direction];
    if (!swapWith) return;
    const ids = movable.map((candidate) => candidate.stopId);
    const a = ids.indexOf(stop.stopId);
    const b = ids.indexOf(swapWith.stopId);
    [ids[a], ids[b]] = [ids[b]!, ids[a]!];
    run(() =>
      reorderStopsAction({ tripId: trip.tripId, orderedStopIds: ids, expectedVersion: trip.version }),
    );
  }

  const tripFinished = !currentStop;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col">
      {/* trip header */}
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <Link
          href="/delivery"
          aria-label={vi.delivery.title}
          className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" aria-hidden />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{trip.tripNumber}</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {vi.trips.deliveredOfTotal(deliveredCount, totalOrders)} ·{' '}
            {currentStop
              ? vi.trips.stopProgress(currentIndex + 1, sortedStops.length)
              : vi.trips.stopComplete}
          </p>
        </div>
        {!tripFinished ? (
          <button
            type="button"
            onClick={() => setReordering(!reordering)}
            className={cn(
              'shrink-0 rounded-md border px-2.5 py-1.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
              reordering ? 'border-primary text-primary' : 'border-border text-muted-foreground',
            )}
          >
            {vi.trips.reorderStops ?? 'Sắp xếp'}
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="mx-4 mt-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}

      {/* Driver mode owns its scroll region — the app shell is overflow-hidden here. */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {currentStop ? (
        <StopPanel
          key={currentStop.stopId}
          trip={trip}
          stop={currentStop}
          stopIndex={currentIndex}
          stopCount={sortedStops.length}
          reordering={reordering}
          pending={pending}
          confirm={confirm}
          setConfirm={setConfirm}
          onComplete={completeOrder}
          onDefer={deferOrders}
          onMove={moveStop}
        />
      ) : (
        /* trip finished — returning state */
        <div className="px-4 py-6 text-center">
          <p className="text-3xl">✓</p>
          <p className="mt-1 text-sm font-semibold">{vi.trips.allDelivered}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {vi.trips.deliveredOfTotal(deliveredCount, totalOrders)}
          </p>
          <a
            href={originNavigationUrl(trip.origin)}
            target="_blank"
            rel="noreferrer"
            className="mt-4 flex h-12 items-center justify-center gap-2 rounded-lg border border-border bg-card text-sm font-medium"
          >
            <Navigation className="size-4" aria-hidden />
            {vi.trips.navigateHome}
          </a>
          {trip.status !== 'closed' ? <EndTripButton trip={trip} pending={pending} run={run} /> : null}
        </div>
      )}

      {/* upcoming stops */}
      {upcomingStops.length > 0 ? (
        <div className="mt-2 px-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {vi.trips.upcomingStops ?? 'Điểm tiếp theo'} ({upcomingStops.length})
          </p>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
            {upcomingStops.map((stop) => (
              <li
                key={stop.stopId}
                className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2"
              >
                {reordering ? (
                  <span className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      aria-label="up"
                      onClick={() => moveStop(stop, -1)}
                      className="p-0.5 text-muted-foreground"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="down"
                      onClick={() => moveStop(stop, 1)}
                      className="p-0.5 text-muted-foreground"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                  </span>
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">
                    {displayLocationText({
                      text: stop.addressText,
                      formattedAddress: stop.formattedAddress,
                      googleMapsUrl: stop.googleMapsUrl,
                    })}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {vi.trips.customersAtStop(stopPending(stop).length)} ·{' '}
                    {stop.orders
                      .filter((order) => order.status === 'pending')
                      .map((order) => order.customerName)
                      .join(', ')}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {upcomingStops.length >= 2 && !reordering ? (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(() => reoptimizeTripAction({ tripId: trip.tripId, expectedVersion: trip.version }))
              }
              className="mt-1.5 text-xs font-medium text-muted-foreground underline"
            >
              {vi.trips.reoptimize}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* completed stops history */}
      {finishedStops.length > 0 ? (
        <div className="mt-3 px-4 pb-6">
          <button
            type="button"
            onClick={() => setShowHistory(!showHistory)}
            className="flex items-center gap-1 text-xs font-medium text-muted-foreground"
          >
            <ChevronDown className={cn('size-3.5 transition-transform', showHistory && 'rotate-180')} aria-hidden />
            {vi.trips.finishedStops ?? 'Các điểm đã xong'} ({finishedStops.length})
          </button>
          {showHistory ? (
            <ul className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-1">
              {finishedStops.map((stop) => (
                <li key={stop.stopId} className="rounded-md border border-border/60 px-3 py-1.5">
                  <p className="truncate text-[11px] text-muted-foreground">
                    {displayLocationText({
                      text: stop.addressText,
                      formattedAddress: stop.formattedAddress,
                      googleMapsUrl: stop.googleMapsUrl,
                    })}
                  </p>
                  {stop.orders.map((order) => (
                    <p key={order.orderId} className="mt-0.5 flex items-center gap-1.5 text-xs">
                      <span
                        className={cn(
                          'font-medium',
                          order.status === 'delivered'
                            ? 'text-success'
                            : order.status === 'deferred'
                              ? 'text-amber-700'
                              : 'text-muted-foreground',
                        )}
                      >
                        {order.status === 'delivered'
                          ? order.outcome === 'delivered_unpaid'
                            ? '◐'
                            : '✓'
                          : order.status === 'deferred'
                            ? '⏳'
                            : '✕'}
                      </span>
                      <span className="truncate">{order.customerName}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {shortOrderId(order.orderNumber)}
                      </span>
                      {order.status === 'delivered' && order.outcome === 'delivered_unpaid' ? (
                        <span className="text-[10px] text-amber-700">{vi.trips.deliveredUnpaidBadge}</span>
                      ) : null}
                      {order.status === 'deferred' ? (
                        <span className="text-[10px] text-amber-700">{vi.trips.deferredBadge}</span>
                      ) : null}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {/* cancel trip — quiet, at the bottom */}
      {trip.status === 'active' ? <CancelTripBlock trip={trip} pending={pending} run={run} /> : null}
      </div>
    </div>
  );
}

function StopPanel({
  trip: _trip,
  stop,
  stopIndex,
  stopCount,
  reordering,
  pending,
  confirm,
  setConfirm,
  onComplete,
  onDefer,
  onMove,
}: {
  trip: ActiveTripData;
  stop: StopData;
  stopIndex: number;
  stopCount: number;
  reordering: boolean;
  pending: boolean;
  confirm: ConfirmState;
  setConfirm: (state: ConfirmState) => void;
  onComplete: (
    stop: StopData,
    order: StopOrderData,
    outcome: 'delivered_paid' | 'delivered_unpaid',
    method?: 'cash' | 'zelle',
    key?: string,
    tipCents?: number,
    tipMethod?: 'cash' | 'zelle',
  ) => void;
  onDefer: (stop: StopData, orderIds: string[]) => void;
  onMove: (stop: StopData, direction: -1 | 1) => void;
}) {
  const pendingOrders = stopPending(stop);
  const resolvedCount = stop.orders.length - pendingOrders.length;
  const totalPortions = stop.orders.reduce(
    (sum, order) =>
      sum +
      (order.itemsSummary.unitCount ??
        (order.itemsSummary.trays ?? 0) + (order.itemsSummary.individuals ?? 0)),
    0,
  );
  const allergyCount = pendingOrders.reduce(
    (sum, order) => sum + order.itemsSummary.allergyNotes.length,
    0,
  );

  return (
    <div className="px-4 pt-3">
      {/* stop header */}
      <div className="rounded-t-lg border border-border bg-card px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {vi.trips.stopProgress(stopIndex + 1, stopCount)}
            </p>
            <p className="mt-0.5 text-sm font-bold break-words">
              {displayLocationText({
                text: stop.addressText,
                formattedAddress: stop.formattedAddress,
                googleMapsUrl: stop.googleMapsUrl,
              })}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {vi.trips.customersAtStop(stop.orders.length)} · {totalPortions}{' '}
              {vi.trips.portionsCount} · {vi.trips.deliveredOfTotal(resolvedCount, stop.orders.length)}
            </p>
            {allergyCount > 0 ? (
              <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-destructive">
                <TriangleAlert className="size-3.5" aria-hidden />
                {allergyCount} {vi.trips.allergyCount}
              </p>
            ) : null}
          </div>
          {reordering ? (
            <span className="flex shrink-0 flex-col">
              <button type="button" aria-label="up" onClick={() => onMove(stop, -1)} className="p-1 text-muted-foreground">
                <ArrowUp className="size-4" />
              </button>
              <button type="button" aria-label="down" onClick={() => onMove(stop, 1)} className="p-1 text-muted-foreground">
                <ArrowDown className="size-4" />
              </button>
            </span>
          ) : null}
        </div>
        <a
          href={navigationUrl(stop)}
          target="_blank"
          rel="noreferrer"
          className="mt-2.5 flex h-11 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-bold text-primary-foreground"
        >
          <Navigation className="size-4" aria-hidden />
          {vi.trips.navigate ?? 'Chỉ đường'}
        </a>
      </div>

      {/* order cards — process in ANY order */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 border-x border-b border-border bg-muted/40 px-2 py-2">
        {stop.orders.map((order) => (
          <OrderCard
            key={order.orderId}
            stop={stop}
            order={order}
            pending={pending}
            confirm={confirm}
            setConfirm={setConfirm}
            onComplete={onComplete}
            onDefer={onDefer}
          />
        ))}
      </div>

      {/* bulk defer */}
      {pendingOrders.length > 1 ? (
        <div className="mt-2">
          {confirm?.kind === 'defer' && confirm.orderIds.length === pendingOrders.length ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5">
              <p className="text-xs font-medium text-amber-900">{vi.trips.deferAllConfirm}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onDefer(stop, confirm.orderIds)}
                  className="h-10 flex-1 rounded-md bg-amber-600 text-xs font-bold text-white disabled:opacity-50"
                >
                  {vi.trips.deferAllRemaining}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm(null)}
                  className="h-10 rounded-md border border-border px-3 text-xs font-medium"
                >
                  {vi.common.cancel ?? 'Hủy'}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                setConfirm({
                  kind: 'defer',
                  orderIds: pendingOrders.map((order) => order.orderId),
                  key: crypto.randomUUID(),
                })
              }
              className="text-xs font-medium text-muted-foreground underline"
            >
              {vi.trips.deferAllRemaining} ({pendingOrders.length})
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function OrderCard({
  stop,
  order,
  pending,
  confirm,
  setConfirm,
  onComplete,
  onDefer,
}: {
  stop: StopData;
  order: StopOrderData;
  pending: boolean;
  confirm: ConfirmState;
  setConfirm: (state: ConfirmState) => void;
  onComplete: (
    stop: StopData,
    order: StopOrderData,
    outcome: 'delivered_paid' | 'delivered_unpaid',
    method?: 'cash' | 'zelle',
    key?: string,
    tipCents?: number,
    tipMethod?: 'cash' | 'zelle',
  ) => void;
  onDefer: (stop: StopData, orderIds: string[]) => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const isPending = order.status === 'pending';
  const paid = order.balanceCents <= 0;
  const activeConfirm = confirm && 'orderId' in confirm && confirm.orderId === order.orderId ? confirm : null;
  const deferConfirm = confirm?.kind === 'defer' && confirm.orderIds.length === 1 && confirm.orderIds[0] === order.orderId ? confirm : null;

  // When a confirm panel opens, bring it into view — the driver should never
  // hunt for the action they just revealed.
  const panelOpen = Boolean(activeConfirm || deferConfirm);
  useEffect(() => {
    if (panelOpen) {
      cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [panelOpen]);

  return (
    <div
      ref={cardRef}
      className={cn(
        'rounded-lg border bg-card px-3 py-2.5',
        isPending ? 'border-border' : 'border-border/50 opacity-80',
      )}
    >
      {/* header: name, order number, phone */}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">
            {order.customerName}{' '}
            <span className="font-normal text-muted-foreground tabular-nums">
              {shortOrderId(order.orderNumber)}
            </span>
          </p>
          {(order.deliveryTimeLocal ?? order.requestedWindow?.startLocal) ? (
            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Clock className="size-3" aria-hidden />
              {order.deliveryTimeLocal ?? order.requestedWindow?.startLocal}
              {order.unit ? ` · ${order.unit}` : ''}
            </p>
          ) : order.unit ? (
            <p className="text-[11px] text-muted-foreground">{order.unit}</p>
          ) : null}
        </div>
        <a
          href={`tel:${order.customerPhone}`}
          aria-label={order.customerPhone}
          className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground"
        >
          <Phone className="size-4" aria-hidden />
        </a>
      </div>

      {/* items + notes */}
      <p className="mt-1 text-xs text-foreground">
        {order.itemsSummary.lines
          ? order.itemsSummary.lines
              .map((line) => (line.quantity > 1 ? `${line.quantity}× ${line.name}` : line.name))
              .join(' · ')
          : [
              (order.itemsSummary.trays ?? 0) > 0 ? `${order.itemsSummary.trays} khay` : '',
              (order.itemsSummary.individuals ?? 0) > 0
                ? `${order.itemsSummary.individuals} phần`
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
      </p>
      {order.itemsSummary.allergyNotes.length > 0 ? (
        <p className="mt-0.5 text-xs font-semibold text-destructive">
          ⚠ {order.itemsSummary.allergyNotes.join('; ')}
        </p>
      ) : null}
      {order.itemsSummary.customNotes.length > 0 ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{order.itemsSummary.customNotes.join('; ')}</p>
      ) : null}
      {order.deliveryInstructions ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{order.deliveryInstructions}</p>
      ) : null}

      {/* money */}
      <div className="mt-1.5 flex items-baseline justify-between border-t border-border/60 pt-1.5">
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatCents(order.totalCents)}
          {order.paidCents > 0 ? ` · đã thu ${formatCents(order.paidCents)}` : ''}
        </span>
        {order.status === 'delivered' ? (
          <span className={cn('text-xs font-bold', order.outcome === 'delivered_unpaid' ? 'text-amber-700' : 'text-success')}>
            {order.outcome === 'delivered_unpaid' ? vi.trips.deliveredUnpaidBadge : `✓ ${vi.trips.markDeliveredPaid}`}
          </span>
        ) : order.status === 'deferred' ? (
          <span className="text-xs font-bold text-amber-700">⏳ {vi.trips.deferredBadge}</span>
        ) : order.status === 'returned' || order.status === 'canceled' ? (
          <span className="text-xs font-medium text-muted-foreground">↩ {order.exceptionReason ?? ''}</span>
        ) : (
          <span className={cn('text-xs font-bold tabular-nums', paid ? 'text-success' : 'text-amber-700')}>
            {paid ? 'Đã thu đủ' : `Còn ${formatCents(order.balanceCents)}`}
          </span>
        )}
      </div>

      {/* actions — only for pending orders */}
      {isPending ? (
        <div className="mt-2">
          {activeConfirm?.kind === 'paid' ? (
            /* confirm paid collection with method + optional tip */
            <PaidConfirmPanel
              order={order}
              method={activeConfirm.method}
              pending={pending}
              onMethodChange={(method) => setConfirm({ ...activeConfirm, method })}
              onConfirm={(tipCents, tipMethod) =>
                onComplete(stop, order, 'delivered_paid', activeConfirm.method, activeConfirm.key, tipCents, tipMethod)
              }
              onCancel={() => setConfirm(null)}
            />
          ) : activeConfirm?.kind === 'unpaid' ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2">
              <p className="text-xs font-medium text-amber-900">
                {vi.trips.markDeliveredUnpaid}? {vi.trips.remainingOrders(0) === '' ? '' : ''}
                {order.balanceCents > 0 ? `Còn thu ${formatCents(order.balanceCents)} — xác nhận sau.` : ''}
              </p>
              <div className="mt-1.5 flex gap-1.5">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onComplete(stop, order, 'delivered_unpaid', undefined, activeConfirm.key)}
                  className="h-10 flex-1 rounded-md bg-amber-600 text-xs font-bold text-white disabled:opacity-50"
                >
                  {vi.trips.markDeliveredUnpaid}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm(null)}
                  className="h-10 rounded-md border border-border px-3 text-xs font-medium"
                >
                  {vi.common.cancel ?? 'Hủy'}
                </button>
              </div>
            </div>
          ) : deferConfirm ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2">
              <p className="text-xs font-medium text-amber-900">{vi.trips.deferConfirm}</p>
              <div className="mt-1.5 flex gap-1.5">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onDefer(stop, [order.orderId])}
                  className="h-10 flex-1 rounded-md bg-amber-600 text-xs font-bold text-white disabled:opacity-50"
                >
                  {vi.trips.deferOrder}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm(null)}
                  className="h-10 rounded-md border border-border px-3 text-xs font-medium"
                >
                  {vi.common.cancel ?? 'Hủy'}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  setConfirm({ kind: 'paid', orderId: order.orderId, key: crypto.randomUUID(), method: 'cash' })
                }
                className="flex h-11 items-center justify-center gap-1 rounded-md bg-success text-xs font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <Check className="size-4" aria-hidden />
                {vi.trips.markDeliveredPaid}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setConfirm({ kind: 'unpaid', orderId: order.orderId, key: crypto.randomUUID() })}
                className="h-11 rounded-md border border-amber-500 bg-amber-50 text-xs font-bold text-amber-800 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {vi.trips.markDeliveredUnpaid}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setConfirm({ kind: 'defer', orderIds: [order.orderId], key: crypto.randomUUID() })}
                className="col-span-2 h-10 rounded-md border border-border bg-card text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {vi.trips.deferOrder}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function EndTripButton({
  trip,
  pending,
  run,
}: {
  trip: ActiveTripData;
  pending: boolean;
  run: (action: () => Promise<{ ok: boolean; error?: string }>) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => setConfirming(true)}
        className="mt-2 h-12 w-full rounded-lg bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50"
      >
        {vi.trips.endTrip}
      </button>
    );
  }
  return (
    <div className="mt-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2.5">
      <p className="text-xs font-medium">{vi.trips.endTripConfirm}</p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            run(() => endTripAction({ tripId: trip.tripId, expectedVersion: trip.version }))
          }
          className="h-10 flex-1 rounded-md bg-primary text-xs font-bold text-primary-foreground disabled:opacity-50"
        >
          {vi.trips.endTrip}
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="h-10 rounded-md border border-border px-3 text-xs font-medium"
        >
          {vi.common.cancel}
        </button>
      </div>
    </div>
  );
}

function CancelTripBlock({
  trip,
  pending,
  run,
}: {
  trip: ActiveTripData;
  pending: boolean;
  run: (action: () => Promise<{ ok: boolean; error?: string }>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) {
    return (
      <div className="px-4 pb-8 pt-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-xs font-medium text-muted-foreground underline"
        >
          {vi.trips.cancelTrip}
        </button>
      </div>
    );
  }
  return (
    <div className="mx-4 mb-8 mt-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5">
      <p className="text-xs font-medium text-destructive">{vi.trips.cancelTripConfirm}</p>
      <input
        type="text"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Lý do hủy chuyến"
        className="mt-2 h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={pending || reason.trim().length < 3}
          onClick={() =>
            run(() =>
              cancelTripAction({ tripId: trip.tripId, expectedVersion: trip.version, reason: reason.trim() }),
            )
          }
          className="h-9 flex-1 rounded-md bg-destructive text-xs font-bold text-white disabled:opacity-40"
        >
          {vi.trips.cancelTripAction}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="h-9 rounded-md border border-border px-3 text-xs font-medium"
        >
          {vi.common.cancel ?? 'Hủy'}
        </button>
      </div>
    </div>
  );
}


function PaidConfirmPanel({
  order,
  method,
  pending,
  onMethodChange,
  onConfirm,
  onCancel,
}: {
  order: StopOrderData;
  method: 'cash' | 'zelle';
  pending: boolean;
  onMethodChange: (method: 'cash' | 'zelle') => void;
  onConfirm: (tipCents: number, tipMethod: 'cash' | 'zelle') => void;
  onCancel: () => void;
}) {
  // Tip entry is optional and compact: a single amount field defaulting to
  // zero, method defaulting to the order payment method but independently
  // changeable — order payment and tip may use different methods.
  const [tipAmount, setTipAmount] = useState('');
  const [tipMethod, setTipMethod] = useState<'cash' | 'zelle'>(method);

  // keep the tip method in sync when the driver switches the payment method,
  // unless they explicitly chose a different tip method
  const [tipMethodTouched, setTipMethodTouched] = useState(false);
  const effectiveTipMethod = tipMethodTouched ? tipMethod : method;

  function parseCents(value: string) {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }

  return (
    <div className="rounded-lg border border-success/40 bg-success/5 px-2.5 py-2">
      <p className="text-xs font-medium">
        {order.balanceCents > 0
          ? `${vi.trips.collectPaymentTitle} ${formatCents(order.balanceCents)}?`
          : vi.trips.alreadyPaidNoDuplicate}
      </p>
      {order.balanceCents > 0 ? (
        <div className="mt-1.5 flex gap-1.5">
          {(['cash', 'zelle'] as const).map((candidate) => (
            <button
              key={candidate}
              type="button"
              onClick={() => onMethodChange(candidate)}
              className={cn(
                'h-9 flex-1 rounded-md border text-xs font-medium',
                method === candidate
                  ? 'border-success bg-success text-white'
                  : 'border-border bg-card',
              )}
            >
              {candidate === 'cash' ? 'Tiền mặt' : 'Zelle'}
            </button>
          ))}
        </div>
      ) : null}

      {/* optional tip — defaults to zero, never part of the order balance */}
      <div className="mt-2 flex items-center gap-1.5 border-t border-success/20 pt-2">
        <label className="shrink-0 text-xs font-medium text-muted-foreground" htmlFor={`tip-${order.orderId}`}>
          {vi.tips?.label ?? 'Tip'} ($)
        </label>
        <input
          id={`tip-${order.orderId}`}
          type="text"
          inputMode="decimal"
          value={tipAmount}
          onChange={(event) => setTipAmount(event.target.value)}
          placeholder="0"
          className="h-9 w-20 rounded-md border border-input bg-card px-2 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {parseCents(tipAmount) > 0 ? (
          <span className="flex flex-1 gap-1">
            {(['cash', 'zelle'] as const).map((candidate) => (
              <button
                key={candidate}
                type="button"
                onClick={() => {
                  setTipMethod(candidate);
                  setTipMethodTouched(true);
                }}
                className={cn(
                  'h-9 flex-1 rounded-md border text-[11px] font-medium',
                  effectiveTipMethod === candidate
                    ? 'border-amber-500 bg-amber-500 text-white'
                    : 'border-border bg-card',
                )}
              >
                {candidate === 'cash' ? 'Tiền mặt' : 'Zelle'}
              </button>
            ))}
          </span>
        ) : null}
      </div>

      <div className="mt-1.5 flex gap-1.5">
        <button
          type="button"
          disabled={pending}
          onClick={() => onConfirm(parseCents(tipAmount), effectiveTipMethod)}
          className="flex h-10 flex-1 items-center justify-center gap-1 rounded-md bg-success text-xs font-bold text-white disabled:opacity-50"
        >
          <Check className="size-3.5" aria-hidden />
          {vi.trips.markDeliveredPaid}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-10 rounded-md border border-border px-3 text-xs font-medium"
        >
          {vi.common.cancel ?? 'Hủy'}
        </button>
      </div>
    </div>
  );
}
