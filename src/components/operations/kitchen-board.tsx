'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { Check, TriangleAlert, Undo2 } from 'lucide-react';

import { PROTEIN_LABELS } from '@/lib/labels';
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

const filterTabs: { key: 'all' | TicketState; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'progress', label: 'In progress' },
  { key: 'ready', label: 'Ready' },
];

export function KitchenBoard({ units }: { units: KitchenUnit[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [filter, setFilter] = useState<'all' | TicketState>('all');

  function transition(orderId: string, itemId: string, target: string) {
    startTransition(async () => {
      const result = await setKitchenUnitStateAction(orderId, itemId, target);
      if (result.ok) router.refresh();
    });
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
        const rank: Record<TicketState, number> = { progress: 0, pending: 1, ready: 2 };
        if (rank[a.state] !== rank[b.state]) return rank[a.state] - rank[b.state];
        const aTime = a.units[0].requestedWindow?.startLocal ?? '99:99';
        const bTime = b.units[0].requestedWindow?.startLocal ?? '99:99';
        return aTime.localeCompare(bTime);
      });
  }, [units]);

  const visible = filter === 'all' ? tickets : tickets.filter((ticket) => ticket.state === filter);
  const counts = {
    all: tickets.length,
    pending: tickets.filter((t) => t.state === 'pending').length,
    progress: tickets.filter((t) => t.state === 'progress').length,
    ready: tickets.filter((t) => t.state === 'ready').length,
  };

  return (
    <div>
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1">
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

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visible.map((ticket) => {
          const first = ticket.units[0];
          const packed = ticket.units.filter((unit) => unit.kitchenState === 'packed').length;
          const total = ticket.units.length;
          const ready = packed === total;
          return (
            <article
              key={ticket.orderId}
              className={cn(
                'overflow-hidden rounded-lg border bg-card',
                ready ? 'border-border opacity-75' : 'border-border',
              )}
            >
              <header className="border-b border-border px-3.5 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/orders/${ticket.orderId}`}
                    className="flex min-w-0 flex-1 items-baseline overflow-hidden rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="shrink-0 text-sm font-semibold whitespace-nowrap text-foreground tabular-nums">
                      {first.orderNumber}
                    </span>
                    <span className="ml-2 truncate text-sm text-muted-foreground">
                      {first.customerName}
                    </span>
                  </Link>
                  <span className="shrink-0 text-xs font-medium text-muted-foreground capitalize">
                    {first.fulfillment}
                    {first.requestedWindow?.startLocal
                      ? ` · ${first.requestedWindow.startLocal}${first.requestedWindow.endLocal ? `–${first.requestedWindow.endLocal}` : ''}`
                      : ''}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <div
                    className="h-1 flex-1 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-valuenow={packed}
                    aria-valuemax={total}
                    aria-label={`${packed} of ${total} portions packed`}
                  >
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        ready ? 'bg-success' : 'bg-primary',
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
                    <li key={unit.itemId} className="px-3.5 py-2.5">
                      <div className="flex items-start gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="text-sm font-medium text-foreground">
                              {unit.productName}
                            </span>
                            {unit.proteinOption !== 'regular' ? (
                              <span className="text-xs text-muted-foreground">
                                {PROTEIN_LABELS[unit.proteinOption]}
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
                                <TriangleAlert
                                  className="mr-1 inline size-3.5 align-[-2px]"
                                  aria-hidden
                                />
                              ) : null}
                              {unit.allergyFlag ? 'Allergy: ' : ''}
                              {unit.note}
                            </p>
                          ) : unit.allergyFlag ? (
                            <p className="mt-0.5 text-sm font-semibold text-destructive">
                              <TriangleAlert
                                className="mr-1 inline size-3.5 align-[-2px]"
                                aria-hidden
                              />
                              Allergy — see order details
                            </p>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {prev ? (
                            <button
                              type="button"
                              aria-label={`Move portion ${unit.index} back to ${prev}`}
                              disabled={pending}
                              onClick={() => transition(unit.orderId, unit.itemId, prev)}
                              className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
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
                                  ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                                  : 'bg-success text-white hover:bg-success/90',
                              )}
                            >
                              {next === 'prepared' ? 'Prepare' : 'Pack'}
                            </button>
                          ) : (
                            <span className="flex h-9 items-center gap-1 rounded-md px-2 text-sm font-medium text-success">
                              <Check className="size-4" aria-hidden />
                              Packed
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
          {tickets.length ? 'No orders in this state.' : 'Nothing to prepare for this date.'}
        </p>
      ) : null}
    </div>
  );
}
