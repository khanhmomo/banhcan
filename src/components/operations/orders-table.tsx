'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, MapPin, Search } from 'lucide-react';

import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

export type OrderRow = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  fulfillment: 'delivery' | 'pickup';
  state: string;
  trays: number;
  portions: number;
  itemCount: number;
  packedCount: number;
  paidCents: number;
  totalCents: number;
  balanceCents: number;
  windowStart?: string;
  windowEnd?: string;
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

const paymentLabel: Record<PaymentStatus, string> = {
  paid: 'Paid',
  partial: 'Partial',
  unpaid: 'Unpaid',
  canceled: 'Canceled',
};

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
  const parts: string[] = [];
  if (row.trays) parts.push(`${row.trays} tray${row.trays > 1 ? 's' : ''}`);
  if (row.portions) parts.push(`${row.portions} portion${row.portions > 1 ? 's' : ''}`);
  return parts.join(' · ') || '—';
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
          return dir * (a.windowStart ?? '99:99').localeCompare(b.windowStart ?? '99:99');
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

  const emptyMessage = rows.length
    ? 'No orders match the current filters.'
    : 'No orders scheduled for this date.';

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
            placeholder="Search name, phone, order #"
            aria-label="Search orders"
            className="h-9 pl-8"
          />
        </div>
        <select
          value={paymentFilter}
          onChange={(event) => setPaymentFilter(event.target.value as typeof paymentFilter)}
          aria-label="Filter by payment status"
          className={selectClass}
        >
          <option value="all">All payments</option>
          <option value="unpaid">Unpaid</option>
          <option value="partial">Partial</option>
          <option value="paid">Paid</option>
          <option value="canceled">Canceled</option>
        </select>
        <select
          value={fulfillmentFilter}
          onChange={(event) => setFulfillmentFilter(event.target.value as typeof fulfillmentFilter)}
          aria-label="Filter by fulfillment"
          className={selectClass}
        >
          <option value="all">Delivery + pickup</option>
          <option value="delivery">Delivery</option>
          <option value="pickup">Pickup</option>
        </select>
        {filtersActive ? (
          <button
            type="button"
            onClick={resetFilters}
            className="h-9 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            Reset filters
          </button>
        ) : null}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40">
              {renderSortHeader('Customer', 'customer')}
              {renderSortHeader('Time', 'time')}
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                Items
              </th>
              {renderSortHeader('Kitchen', 'kitchen')}
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                Payment
              </th>
              {renderSortHeader('Balance', 'balance', 'text-right')}
              {renderSortHeader('Total', 'total')}
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                Type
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
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground tabular-nums">
                    {row.windowStart
                      ? `${row.windowStart}${row.windowEnd ? `–${row.windowEnd}` : ''}`
                      : '—'}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{itemsSummary(row)}</td>
                  <td
                    className={cn(
                      'px-3 py-2.5 whitespace-nowrap tabular-nums',
                      kitchenTone[kitchen],
                    )}
                  >
                    {row.packedCount}/{row.itemCount}
                    {kitchen === 'ready' ? ' ready' : ''}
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
                  <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground capitalize">
                    {row.fulfillment}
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
                Reset filters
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
            <Link
              key={row.id}
              href={`/orders/${row.id}`}
              className={cn(
                'flex items-center gap-3 border-b border-border/60 px-3.5 py-3 outline-none last:border-0 focus-visible:bg-accent active:bg-accent',
                canceled && 'opacity-55',
              )}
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
                  {row.windowStart ? (
                    <>
                      <span aria-hidden>·</span>
                      <span className="shrink-0 tabular-nums">{row.windowStart}</span>
                    </>
                  ) : null}
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs">
                  <span className={cn('font-medium', paymentTone[payment])}>
                    {paymentLabel[payment]}
                    {payment === 'partial' || payment === 'unpaid'
                      ? row.balanceCents > 0
                        ? ` · ${formatCents(row.balanceCents)} due`
                        : ''
                      : ''}
                  </span>
                  <span aria-hidden className="text-border">
                    ·
                  </span>
                  <span className={kitchenTone[kitchen]}>
                    Kitchen {row.packedCount}/{row.itemCount}
                  </span>
                  <span aria-hidden className="text-border">
                    ·
                  </span>
                  <span className="text-muted-foreground capitalize">{row.fulfillment}</span>
                  {row.needsAddress ? (
                    <span className="flex items-center gap-0.5 font-medium text-amber-700">
                      <MapPin className="size-3" aria-hidden />
                      Address needed
                    </span>
                  ) : null}
                </div>
              </div>
            </Link>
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
                Reset filters
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
