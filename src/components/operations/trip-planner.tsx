'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck, Clock, MapPin, TriangleAlert } from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatCents } from '@/lib/money';
import { formatPhone } from '@/lib/labels';
import { vi } from '@/lib/vi';

export type PlannerRow = {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  locationText: string;
  unit?: string;
  windowStart?: string;
  windowEnd?: string;
  trays: number;
  individuals: number;
  balanceCents: number;
  totalCents: number;
  deliveryInstructions: string;
  allergyNotes: string[];
  isTest: boolean;
};

/**
 * Selectable ready-to-deliver queue. All eligible rows default to selected;
 * the driver can deselect or individually pick orders before planning.
 */
export function TripPlanner({
  rows,
  isTest,
  originConfigured,
  businessDate,
}: {
  rows: PlannerRow[];
  isTest: boolean;
  originConfigured: boolean;
  businessDate: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(rows.map((r) => r.id)));

  const chosen = useMemo(() => rows.filter((row) => selected.has(row.id)), [rows, selected]);
  const totals = useMemo(
    () => ({
      trays: chosen.reduce((sum, row) => sum + row.trays, 0),
      individuals: chosen.reduce((sum, row) => sum + row.individuals, 0),
      collected: chosen.reduce(
        (sum, row) => sum + (row.totalCents - Math.max(row.balanceCents, 0)),
        0,
      ),
      outstanding: chosen.reduce((sum, row) => sum + Math.max(row.balanceCents, 0), 0),
      allergies: chosen.filter((row) => row.allergyNotes.length > 0).length,
    }),
    [chosen],
  );

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="grid gap-2.5">
      {rows.map((row) => {
        const checked = selected.has(row.id);
        return (
          <div
            key={row.id}
            className={cn(
              'rounded-lg border bg-card px-4 py-3 transition-colors',
              checked ? 'border-primary/50' : 'border-border opacity-70',
            )}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <label className="flex min-w-0 cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(row.id)}
                  className="size-5 shrink-0 accent-primary"
                  aria-label={`${row.customerName} ${row.orderNumber}`}
                />
                <span className="truncate text-sm font-semibold text-foreground">
                  {row.customerName}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {row.orderNumber}
                </span>
              </label>
              <div className="flex shrink-0 items-center gap-3 text-xs">
                {row.windowStart ? (
                  <span className="flex items-center gap-1 font-medium text-foreground tabular-nums">
                    <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                    {row.windowStart}
                    {row.windowEnd ? `–${row.windowEnd}` : ''}
                  </span>
                ) : null}
                <span className="flex items-center gap-1 font-medium text-success">
                  <CircleCheck className="size-3.5" aria-hidden />
                  {vi.delivery.ready}
                </span>
              </div>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 pl-7 text-sm">
              <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
                <MapPin className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">
                  {row.locationText}
                  {row.unit ? ` · ${row.unit}` : ''}
                </span>
              </span>
              <span className="text-muted-foreground tabular-nums">{formatPhone(row.phone)}</span>
              <span className="text-muted-foreground">
                {[
                  row.trays ? `${row.trays} ${vi.trips.traysCount}` : '',
                  row.individuals ? `${row.individuals} ${vi.trips.portionsCount}` : '',
                ]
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
              {row.allergyNotes.length > 0 ? (
                <span className="flex items-center gap-1 font-medium text-destructive">
                  <TriangleAlert className="size-3.5" aria-hidden />
                  {row.allergyNotes.join(', ')}
                </span>
              ) : null}
            </div>

            {row.deliveryInstructions ? (
              <p className="mt-2 ml-7 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs leading-5 text-foreground">
                {row.deliveryInstructions}
              </p>
            ) : null}
          </div>
        );
      })}

      {/* planning summary + action */}
      <div className="sticky bottom-20 z-10 mt-1 rounded-lg border border-primary/40 bg-card px-4 py-3 shadow-lg md:bottom-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="font-semibold text-foreground">
            {vi.trips.selectedSummary(chosen.length)}
          </span>
          <span className="text-muted-foreground">
            {totals.trays} {vi.trips.traysCount} · {totals.individuals} {vi.trips.portionsCount}
          </span>
          <span className="text-muted-foreground tabular-nums">
            {vi.trips.collected} {formatCents(totals.collected)}
          </span>
          <span
            className={cn(
              'tabular-nums',
              totals.outstanding > 0 ? 'font-semibold text-warning' : 'text-muted-foreground',
            )}
          >
            {vi.trips.toCollect} {formatCents(totals.outstanding)}
          </span>
          {totals.allergies > 0 ? (
            <span className="flex items-center gap-1 text-xs font-medium text-destructive">
              <TriangleAlert className="size-3.5" aria-hidden />
              {totals.allergies} {vi.trips.allergyCount}
            </span>
          ) : null}
        </div>
        {!originConfigured ? (
          <p className="mt-2 text-xs font-medium text-amber-700">
            {vi.trips.needsOrigin}{' '}
            <Link href="/settings" className="underline">
              {vi.pwa.settingsTitle}
            </Link>
          </p>
        ) : null}
        <button
          type="button"
          disabled={chosen.length === 0 || !originConfigured}
          onClick={() => {
            const ids = chosen.map((row) => row.id).join(',');
            router.push(`/delivery/plan?date=${businessDate}&ids=${ids}${isTest ? '&test=1' : ''}`);
          }}
          className="mt-2.5 w-full rounded-md bg-primary px-4 py-3 text-base font-semibold text-primary-foreground transition-colors disabled:opacity-40 sm:w-auto sm:py-2.5 sm:text-sm"
        >
          {vi.trips.planRoute} →
        </button>
      </div>
    </div>
  );
}
