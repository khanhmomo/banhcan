'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Banknote,
  Check,
  ChefHat,
  MapPin,
  Package,
  Search,
  ShoppingBag,
  Truck,
} from 'lucide-react';

import { formatCents } from '@/lib/money';
import { deleteOrdersAction, previewDeleteOrdersAction } from '@/server/actions/operations';
import type { DeletePreview } from '@/server/services/deletion';
import { vi } from '@/lib/vi';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { PickupCompletionButton } from '@/components/operations/pickup-completion';

export type OrderRow = {
  id: string;
  orderNumber: string;
  version: number;
  customerName: string;
  customerPhone: string;
  fulfillment: 'delivery' | 'pickup';
  state: string;
  itemsText: string;
  itemCount: number;
  packedCount: number;
  preparedCount: number;
  paidCents: number;
  totalCents: number;
  balanceCents: number;
  deliveryTime?: string;
  needsAddress?: boolean;
};

type PaymentStatus = 'paid' | 'partial' | 'unpaid' | 'canceled';

function paymentStatus(row: OrderRow): PaymentStatus {
  if (row.state === 'canceled') return 'canceled';
  if (row.totalCents === 0 || row.paidCents >= row.totalCents) return 'paid';
  if (row.paidCents > 0) return 'partial';
  return 'unpaid';
}

function kitchenStatus(row: OrderRow): 'ready' | 'progress' | 'pending' {
  if (row.itemCount > 0 && row.packedCount === row.itemCount) return 'ready';
  if (row.packedCount > 0) return 'progress';
  return 'pending';
}

const paymentLabel: Record<PaymentStatus, string> = { ...vi.paymentStates };

const paymentTone: Record<PaymentStatus, string> = {
  paid: 'text-success',
  partial: 'text-warning',
  unpaid: 'text-destructive',
  canceled: 'text-muted-foreground',
};

const kitchenTone = {
  ready: 'text-success',
  progress: 'text-warning',
  pending: 'text-muted-foreground',
} as const;

function itemsSummary(row: OrderRow) {
  return row.itemsText || '—';
}

/**
 * Compact four-step order progress — read-only, derived entirely from
 * existing kitchen, delivery, and payment state. Steps are independent:
 * a prepaid order shows a green payment step while kitchen steps are gray.
 */
function ProgressSteps({ row }: { row: OrderRow }) {
  const cooked = row.itemCount > 0 && row.preparedCount + row.packedCount >= row.itemCount;
  const packed = row.itemCount > 0 && row.packedCount >= row.itemCount;
  const delivered = row.state === 'delivered' || row.state === 'picked_up';
  const paid = paymentStatus(row) === 'paid';
  const pickup = row.fulfillment === 'pickup';
  const steps = [
    { label: 'Đã nấu', icon: ChefHat, done: cooked },
    { label: 'Đã gói', icon: Package, done: packed },
    { label: pickup ? vi.pickup.received : 'Đã giao', icon: pickup ? ShoppingBag : Truck, done: delivered },
    { label: 'Đã thu tiền', icon: Banknote, done: paid },
  ];
  return (
    <div className="flex w-full items-start" aria-hidden>
      {steps.map((step, index) => {
        const Icon = step.icon;
        return (
          <div key={step.label} className="contents">
            {index > 0 ? (
              <span
                className={cn(
                  'mt-2 h-px min-w-1 flex-1',
                  steps[index - 1]!.done && step.done ? 'bg-success/60' : 'bg-border',
                )}
              />
            ) : null}
            <div className="flex shrink-0 flex-col items-center gap-0.5">
              <span
                className={cn(
                  'flex size-4 items-center justify-center rounded-full',
                  step.done ? 'bg-success text-white' : 'bg-muted text-muted-foreground',
                )}
              >
                {step.done ? (
                  <Check className="size-2.5" strokeWidth={3.5} />
                ) : (
                  <Icon className="size-2.5" />
                )}
              </span>
              <span
                className={cn(
                  'text-[9px] leading-none whitespace-nowrap',
                  step.done ? 'font-medium text-success' : 'text-muted-foreground',
                )}
              >
                {step.label}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** True when a pickup order is fully packed and awaiting customer handover. */
function pickupReady(row: OrderRow): boolean {
  return (
    row.fulfillment === 'pickup' &&
    row.state === 'open' &&
    row.itemCount > 0 &&
    row.packedCount >= row.itemCount
  );
}

type SortKey = 'customer' | 'time' | 'kitchen' | 'balance' | 'total';

const selectClass =
  'h-9 rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25';

export function OrdersTable({ rows }: { rows: OrderRow[] }) {
  const [query, setQuery] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<'all' | 'delivery' | 'pickup'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('time');
  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [preview, setPreview] = useState<DeletePreview | null>(null);
  const [actionError, setActionError] = useState('');
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (paymentFilter !== 'all' && paymentStatus(row) !== paymentFilter) return false;
      if (fulfillmentFilter !== 'all' && row.fulfillment !== fulfillmentFilter) return false;
      if (!q) return true;
      return (
        row.customerName.toLowerCase().includes(q) ||
        row.orderNumber.toLowerCase().includes(q) ||
        row.customerPhone.includes(q.replace(/\D/g, '')) ||
        row.customerPhone.includes(q)
      );
    });
    const dir = sortAsc ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case 'customer':
          return dir * a.customerName.localeCompare(b.customerName);
        case 'time':
          return dir * (a.deliveryTime ?? '99:99').localeCompare(b.deliveryTime ?? '99:99');
        case 'kitchen':
          return (
            dir *
            (a.packedCount / Math.max(a.itemCount, 1) - b.packedCount / Math.max(b.itemCount, 1))
          );
        case 'balance':
          return dir * (a.balanceCents - b.balanceCents);
        case 'total':
          return dir * (a.totalCents - b.totalCents);
      }
    });
  }, [rows, query, paymentFilter, fulfillmentFilter, sortKey, sortAsc]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((current) => !current);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  }

  const filteredIds = useMemo(() => filtered.map((row) => row.id), [filtered]);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selected.has(id));

  function toggleSelect(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllFiltered() {
    setSelected((current) => {
      const next = new Set(current);
      if (allFilteredSelected) {
        for (const id of filteredIds) next.delete(id);
      } else {
        for (const id of filteredIds) next.add(id);
      }
      return next;
    });
  }

  function beginDelete() {
    setActionError('');
    setConfirmingDelete(true);
    setPreview(null);
    const ids = [...selected];
    startTransition(async () => {
      try {
        setPreview(await previewDeleteOrdersAction(ids));
      } catch {
        setActionError(vi.common.genericError);
      }
    });
  }

  function confirmBulkDelete() {
    setActionError('');
    const ids = [...selected];
    startTransition(async () => {
      const result = await deleteOrdersAction(ids);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      setSelected(new Set());
      setConfirmingDelete(false);
      setPreview(null);
      router.refresh();
    });
  }

  function renderSortHeader(label: string, sortKeyName: SortKey, className?: string) {
    const active = sortKey === sortKeyName;
    const Icon = active ? (sortAsc ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <th
        key={sortKeyName}
        className={cn('px-3 py-2 text-left text-xs font-medium text-muted-foreground', className)}
      >
        <button
          type="button"
          onClick={() => toggleSort(sortKeyName)}
          className={cn(
            'inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
            active && 'text-foreground',
          )}
        >
          {label}
          <Icon className="size-3" aria-hidden />
        </button>
      </th>
    );
  }

  const filtersActive =
    query.trim() !== '' || paymentFilter !== 'all' || fulfillmentFilter !== 'all';

  function resetFilters() {
    setQuery('');
    setPaymentFilter('all');
    setFulfillmentFilter('all');
  }

  const emptyMessage = rows.length ? vi.orders.emptyFiltered : vi.orders.empty;

  return (
    <div>
      {/* Filters toolbar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-44 flex-1 sm:max-w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={vi.orders.searchPlaceholder}
            aria-label={vi.common.search}
            className="h-9 pl-8"
          />
        </div>
        <select
          value={paymentFilter}
          onChange={(event) => setPaymentFilter(event.target.value as typeof paymentFilter)}
          aria-label={vi.orders.allPayments}
          className={selectClass}
        >
          <option value="all">{vi.orders.allPayments}</option>
          <option value="unpaid">{vi.paymentStates.unpaid}</option>
          <option value="partial">{vi.paymentStates.partial}</option>
          <option value="paid">{vi.paymentStates.paid}</option>
          <option value="canceled">{vi.paymentStates.canceled}</option>
        </select>
        <select
          value={fulfillmentFilter}
          onChange={(event) => setFulfillmentFilter(event.target.value as typeof fulfillmentFilter)}
          aria-label={vi.orders.allFulfillment}
          className={selectClass}
        >
          <option value="all">{vi.orders.allFulfillment}</option>
          <option value="delivery">{vi.fulfillment.delivery}</option>
          <option value="pickup">{vi.fulfillment.pickup}</option>
        </select>
        {filtered.length > 0 ? (
          <button
            type="button"
            onClick={toggleSelectAllFiltered}
            className="h-9 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {vi.orders.selectAll}
          </button>
        ) : null}
        {filtersActive ? (
          <button
            type="button"
            onClick={resetFilters}
            className="h-9 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {vi.common.resetFilters}
          </button>
        ) : null}
      </div>

      {/* Bulk selection bar */}
      {selected.size > 0 ? (
        <div className="mb-3 rounded-lg border border-primary/30 bg-primary/5 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-foreground">
              {vi.orders.selectedCount(selected.size)}
            </span>
            <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
              {!confirmingDelete ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={beginDelete}
                  className="h-8 rounded-md bg-destructive px-2.5 text-xs font-medium text-white outline-none hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {vi.orders.deleteSelected}
                </button>
              ) : null}
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setSelected(new Set());
                  setConfirmingDelete(false);
                  setPreview(null);
                }}
                className="h-8 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {vi.orders.clearSelection}
              </button>
            </div>
          </div>

          {confirmingDelete ? (
            <div className="mt-2.5 rounded-md border border-destructive/25 bg-destructive/5 p-3">
              <p className="text-sm font-medium text-foreground">
                {preview
                  ? vi.orders.bulkDeleteTitle(preview.deletableCount)
                  : vi.orders.previewLoading}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{vi.orders.bulkDeleteBody}</p>
              {preview ? (
                <>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
                    <span>
                      {vi.orders.bulkPreviewTotal}:{' '}
                      <strong>{formatCents(preview.totalCents)}</strong>
                    </span>
                    <span>
                      {vi.orders.bulkPreviewPaid}:{' '}
                      <strong>{formatCents(preview.netPaidCents)}</strong>
                    </span>
                    <span>
                      {vi.orders.bulkPreviewOutstanding}:{' '}
                      <strong>{formatCents(preview.outstandingCents)}</strong>
                    </span>
                  </div>
                  {preview.rows.some((row) => row.activeTripNumber) ? (
                    <div className="mt-2 rounded-md border border-amber-300/60 bg-amber-50 p-2">
                      <ul className="space-y-1">
                        {preview.rows
                          .filter((row) => row.activeTripNumber)
                          .map((row) => (
                            <li key={row.orderId} className="text-xs text-amber-900">
                              <span className="font-medium tabular-nums">{row.orderNumber}</span>{' '}
                              {vi.orders.bulkInTripNote(row.activeTripNumber!)}
                            </li>
                          ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              ) : null}
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  disabled={pending || !preview || preview.deletableCount === 0}
                  onClick={confirmBulkDelete}
                  className="h-8 rounded-md bg-destructive px-3 text-xs font-medium text-white outline-none hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {vi.orders.deleteConfirmAction}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setConfirmingDelete(false);
                    setPreview(null);
                  }}
                  className="h-8 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {vi.common.cancel}
                </button>
              </div>
            </div>
          ) : null}
          {actionError ? <p className="mt-2 text-xs text-destructive">{actionError}</p> : null}
        </div>
      ) : null}

      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40">
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAllFiltered}
                  aria-label={vi.orders.selectAll}
                  className="size-4 accent-primary"
                />
              </th>
              {renderSortHeader(vi.orders.columns.customer, 'customer')}
              {renderSortHeader(vi.orders.columns.window, 'time')}
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                {vi.orders.columns.items}
              </th>
              {renderSortHeader(vi.orders.columns.kitchen, 'kitchen')}
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                {vi.orders.columns.payment}
              </th>
              {renderSortHeader(vi.orders.columns.balance, 'balance', 'text-right')}
              {renderSortHeader(vi.orders.columns.total, 'total')}
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                {vi.orders.columns.fulfillment}
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => {
              const payment = paymentStatus(row);
              const kitchen = kitchenStatus(row);
              const canceled = row.state === 'canceled';
              return (
                <tr
                  key={row.id}
                  className={cn(
                    'group border-b border-border/60 transition-colors last:border-0 hover:bg-accent/70',
                    canceled && 'opacity-55',
                  )}
                >
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={selected.has(row.id)}
                      onChange={() => toggleSelect(row.id)}
                      aria-label={`${vi.orders.selectAll} ${row.orderNumber}`}
                      className="size-4 accent-primary"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <Link
                      href={`/orders/${row.id}`}
                      className="block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        className="block max-w-56 truncate font-medium text-foreground group-hover:text-primary"
                        title={row.customerName}
                      >
                        {row.customerName}
                      </span>
                      <span className="block text-xs text-muted-foreground tabular-nums">
                        {row.orderNumber}
                      </span>
                      <span className="mt-1.5 block max-w-56">
                        <ProgressSteps row={row} />
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground tabular-nums">
                    {row.deliveryTime ?? '—'}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{itemsSummary(row)}</td>
                  <td
                    className={cn(
                      'px-3 py-2.5 whitespace-nowrap tabular-nums',
                      kitchenTone[kitchen],
                    )}
                  >
                    {row.packedCount}/{row.itemCount}
                    {kitchen === 'ready' ? ` ${vi.delivery.ready.toLowerCase()}` : ''}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-2.5 whitespace-nowrap font-medium',
                      paymentTone[payment],
                    )}
                  >
                    {paymentLabel[payment]}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                    {row.balanceCents > 0 && !canceled ? (
                      <span className="font-medium text-warning">
                        {formatCents(row.balanceCents)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap font-medium tabular-nums">
                    {formatCents(row.totalCents)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                    {vi.fulfillment[row.fulfillment as 'delivery' | 'pickup']}
                    {pickupReady(row) ? (
                      <div className="mt-1.5 w-40">
                        <PickupCompletionButton row={row} />
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!filtered.length ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">{emptyMessage}</p>
            {filtersActive ? (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-2 text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {vi.common.resetFilters}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Mobile rows */}
      <div className="overflow-hidden rounded-lg border border-border bg-card lg:hidden">
        {filtered.map((row) => {
          const payment = paymentStatus(row);
          const kitchen = kitchenStatus(row);
          const canceled = row.state === 'canceled';
          return (
            <div
              key={row.id}
              className={cn(
                'border-b border-border/60 px-3.5 py-3 last:border-0',
                canceled && 'opacity-55',
              )}
            >
             <div className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={selected.has(row.id)}
                onChange={() => toggleSelect(row.id)}
                aria-label={`${vi.orders.selectAll} ${row.orderNumber}`}
                className="size-5 shrink-0 accent-primary"
              />
              <Link
                href={`/orders/${row.id}`}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-sm outline-none focus-visible:bg-accent active:bg-accent"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="truncate text-sm font-medium text-foreground"
                      title={row.customerName}
                    >
                      {row.customerName}
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">
                      {formatCents(row.totalCents)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums">#{row.orderNumber.split('-').pop()}</span>
                    <span aria-hidden>·</span>
                    <span className="truncate">{itemsSummary(row)}</span>
                    {row.deliveryTime ? (
                      <>
                        <span aria-hidden>·</span>
                        <span className="shrink-0 tabular-nums">{row.deliveryTime}</span>
                      </>
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className={cn('font-medium', paymentTone[payment])}>
                      {paymentLabel[payment]}
                      {payment === 'partial' || payment === 'unpaid'
                        ? row.balanceCents > 0
                          ? ` · còn ${formatCents(row.balanceCents)}`
                          : ''
                        : ''}
                    </span>
                    <span aria-hidden className="text-border">
                      ·
                    </span>
                    <span className={kitchenTone[kitchen]}>
                      Bếp {row.packedCount}/{row.itemCount}
                    </span>
                    <span aria-hidden className="text-border">
                      ·
                    </span>
                    <span className="text-muted-foreground">
                      {vi.fulfillment[row.fulfillment as 'delivery' | 'pickup']}
                    </span>
                    {row.needsAddress ? (
                      <span className="flex items-center gap-0.5 font-medium text-amber-700">
                        <MapPin className="size-3" aria-hidden />
                        {vi.location.shortWarning}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5">
                    <ProgressSteps row={row} />
                  </div>
                </div>
              </Link>
             </div>
             {pickupReady(row) ? (
               <div className="mt-2 pl-7">
                 <PickupCompletionButton row={row} />
               </div>
             ) : null}
            </div>
          );
        })}
        {!filtered.length ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">{emptyMessage}</p>
            {filtersActive ? (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-2 text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {vi.common.resetFilters}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
