'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { Check, Maximize, Minimize, TriangleAlert, Undo2 } from 'lucide-react';

import { PROTEIN_LABELS } from '@/lib/labels';
import { vi } from '@/lib/vi';
import { cn } from '@/lib/utils';
import { setKitchenUnitStateAction } from '@/server/actions/operations';

export type KitchenUnit = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  fulfillment: 'delivery' | 'pickup';
  requestedWindow?: { startLocal: string; endLocal: string };
  itemId: string;
  index: number;
  productName: string;
  proteinOption: string;
  note: string;
  allergyFlag: boolean;
  kitchenState: 'pending' | 'prepared' | 'packed';
};

const NEXT_STATE = { pending: 'prepared', prepared: 'packed' } as const;
const PREV_STATE = { prepared: 'pending', packed: 'prepared' } as const;

type TicketState = 'pending' | 'progress' | 'ready';

function ticketState(units: KitchenUnit[]): TicketState {
  const packed = units.filter((unit) => unit.kitchenState === 'packed').length;
  if (packed === units.length) return 'ready';
  if (packed > 0 || units.some((unit) => unit.kitchenState === 'prepared')) return 'progress';
  return 'pending';
}

function shortNumber(orderNumber: string) {
  const suffix = orderNumber.split('-').pop() ?? orderNumber;
  return `#${suffix}`;
}

const filterTabs: { key: 'active' | 'pending' | 'progress' | 'ready'; label: string }[] = [
  { key: 'active', label: vi.kitchen.filterActive },
  { key: 'pending', label: vi.kitchen.filterPending },
  { key: 'progress', label: vi.kitchen.filterProgress },
  { key: 'ready', label: vi.kitchen.filterReady },
];

export function KitchenBoard({ units }: { units: KitchenUnit[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [filter, setFilter] = useState<'active' | 'pending' | 'progress' | 'ready'>('active');
  const [fullscreen, setFullscreen] = useState(false);

  // Multi-device sync: the kitchen display is typically a shared screen while
  // orders are entered on other devices. Poll like Driver Mode does — cheap
  // server-component refresh, no client state is lost.
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 10000);
    return () => clearInterval(timer);
  }, [router]);

  function transition(orderId: string, itemId: string, target: string) {
    startTransition(async () => {
      const result = await setKitchenUnitStateAction(orderId, itemId, target);
      if (result.ok) router.refresh();
    });
  }

  async function toggleFullscreen() {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => {});
      setFullscreen(true);
    } else {
      await document.exitFullscreen().catch(() => {});
      setFullscreen(false);
    }
  }

  const tickets = useMemo(() => {
    const grouped = new Map<string, KitchenUnit[]>();
    for (const unit of units) {
      grouped.set(unit.orderId, [...(grouped.get(unit.orderId) ?? []), unit]);
    }
    return [...grouped.entries()]
      .map(([orderId, orderUnits]) => ({
        orderId,
        units: orderUnits,
        state: ticketState(orderUnits),
      }))
      .sort((a, b) => {
        const aTime = a.units[0].requestedWindow?.startLocal ?? '99:99';
        const bTime = b.units[0].requestedWindow?.startLocal ?? '99:99';
        return aTime.localeCompare(bTime);
      });
  }, [units]);

  const visible = tickets.filter((ticket) => {
    if (filter === 'active') return ticket.state !== 'ready';
    return ticket.state === filter;
  });
  const counts = {
    active: tickets.filter((t) => t.state !== 'ready').length,
    pending: tickets.filter((t) => t.state === 'pending').length,
    progress: tickets.filter((t) => t.state === 'progress').length,
    ready: tickets.filter((t) => t.state === 'ready').length,
  };

  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <div className="flex flex-1 gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1">
          {filterTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={cn(
                'flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filter === tab.key
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
              <span className="text-xs text-muted-foreground tabular-nums">{counts[tab.key]}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          aria-label={fullscreen ? vi.common.exitFullscreen : vi.common.fullscreen}
          title={fullscreen ? vi.common.exitFullscreen : vi.common.fullscreen}
          className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {fullscreen ? (
            <Minimize className="size-4" aria-hidden />
          ) : (
            <Maximize className="size-4" aria-hidden />
          )}
        </button>
      </div>

      {/* Masonry-style columns keep tickets at natural height */}
      <div className="columns-1 gap-3 md:columns-2 xl:columns-3 [&>*]:mb-3">
        {visible.map((ticket) => {
          const first = ticket.units[0];
          const packed = ticket.units.filter((unit) => unit.kitchenState === 'packed').length;
          const total = ticket.units.length;
          const ready = packed === total;
          return (
            <article
              key={ticket.orderId}
              className="overflow-hidden rounded-lg border border-border bg-card break-inside-avoid"
            >
              <header className="border-b border-border px-3.5 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-baseline gap-2">
                    <Link
                      href={`/orders/${ticket.orderId}`}
                      className="shrink-0 rounded-sm text-xs font-medium text-muted-foreground tabular-nums outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                      title={first.orderNumber}
                    >
                      {shortNumber(first.orderNumber)}
                    </Link>
                    <span className="truncate text-[15px] font-semibold text-foreground">
                      {first.customerName}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 text-sm font-semibold tabular-nums',
                      first.requestedWindow?.startLocal
                        ? 'text-foreground'
                        : 'text-muted-foreground',
                    )}
                  >
                    {first.requestedWindow?.startLocal
                      ? `${first.requestedWindow.startLocal}${first.requestedWindow.endLocal ? `–${first.requestedWindow.endLocal}` : ''}`
                      : vi.kitchen.anyTime}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    {vi.fulfillment[first.fulfillment]}
                  </span>
                  <div
                    className="h-1 flex-1 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-valuenow={packed}
                    aria-valuemax={total}
                    aria-label={`${packed}/${total} ${vi.kitchen.portionsPacked}`}
                  >
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        ready ? 'bg-success' : packed > 0 ? 'bg-warning' : 'bg-border',
                      )}
                      style={{ width: `${total ? (packed / total) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {packed}/{total}
                  </span>
                </div>
              </header>
              <ul className="divide-y divide-border/60">
                {ticket.units.map((unit) => {
                  const next = NEXT_STATE[unit.kitchenState as keyof typeof NEXT_STATE];
                  const prev = PREV_STATE[unit.kitchenState as keyof typeof PREV_STATE];
                  return (
                    <li
                      key={unit.itemId}
                      className={cn(
                        'px-3.5 py-2.5',
                        unit.kitchenState === 'prepared' && 'bg-warning/[0.06]',
                        unit.kitchenState === 'packed' && 'bg-success/[0.05]',
                      )}
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span
                              className={cn(
                                'text-sm font-medium',
                                unit.kitchenState === 'packed'
                                  ? 'text-muted-foreground'
                                  : 'text-foreground',
                              )}
                            >
                              {unit.productName}
                            </span>
                            {unit.proteinOption !== 'regular' ? (
                              <span className="text-xs text-muted-foreground">
                                {PROTEIN_LABELS[unit.proteinOption]}
                              </span>
                            ) : null}
                            {unit.kitchenState === 'prepared' ? (
                              <span className="text-xs font-medium text-warning">
                                {vi.kitchen.preparedShort}
                              </span>
                            ) : null}
                          </div>
                          {unit.note ? (
                            <p
                              className={cn(
                                'mt-0.5 text-sm leading-snug',
                                unit.allergyFlag
                                  ? 'font-semibold text-destructive'
                                  : 'text-muted-foreground',
                              )}
                            >
                              {unit.allergyFlag ? (
                                <>
                                  <TriangleAlert
                                    className="mr-1 inline size-3.5 align-[-2px]"
                                    aria-hidden
                                  />
                                  {vi.orderDetail.allergyLabel}
                                </>
                              ) : null}
                              {unit.note}
                            </p>
                          ) : unit.allergyFlag ? (
                            <p className="mt-0.5 text-sm font-semibold text-destructive">
                              <TriangleAlert
                                className="mr-1 inline size-3.5 align-[-2px]"
                                aria-hidden
                              />
                              {vi.kitchen.allergySeeOrder}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {prev ? (
                            <button
                              type="button"
                              aria-label={`${vi.kitchen.moveBack} ${unit.index}`}
                              disabled={pending}
                              onClick={() => transition(unit.orderId, unit.itemId, prev)}
                              className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:bg-accent disabled:opacity-40"
                            >
                              <Undo2 className="size-4" aria-hidden />
                            </button>
                          ) : null}
                          {next ? (
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => transition(unit.orderId, unit.itemId, next)}
                              className={cn(
                                'flex h-9 items-center gap-1 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
                                next === 'prepared'
                                  ? 'bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80'
                                  : 'bg-success text-white hover:bg-success/90 active:bg-success/80',
                              )}
                            >
                              {next === 'prepared' ? vi.kitchen.prepare : vi.kitchen.pack}
                            </button>
                          ) : (
                            <span className="flex h-9 items-center gap-1 rounded-md px-2 text-sm font-medium text-success">
                              <Check className="size-4" aria-hidden />
                              {vi.kitchen.packed}
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>
      {!visible.length ? (
        <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {tickets.length
            ? filter === 'active'
              ? vi.kitchen.emptyReady
              : vi.kitchen.emptyFilter
            : vi.kitchen.emptyDate}
        </p>
      ) : null}
    </div>
  );
}
