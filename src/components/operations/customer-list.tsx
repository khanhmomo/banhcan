'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Trash2, X } from 'lucide-react';

import { vi } from '@/lib/vi';
import { deleteCustomerAction } from '@/server/actions/operations';
import { Button } from '@/components/ui/button';

export type CustomerListRow = {
  id: string;
  displayName: string;
  phone: string;
  firstAddress?: string;
};

/**
 * Saved customer list with per-row removal. Rows are removed from local state
 * immediately after the server confirms deletion — no refresh needed. The
 * deletion itself is the recoverable server-side soft delete: the customer
 * disappears everywhere operational (list, autocomplete, order creation)
 * while all orders, payments and reports are preserved.
 */
export function CustomerList({
  rows,
  emptyMessage,
}: {
  rows: CustomerListRow[];
  emptyMessage: string;
}) {
  // Rows stay derived from server data so background synchronization updates
  // the list in place; only confirmed deletions are subtracted locally.
  const [removedIds, setRemovedIds] = useState<Set<string>>(new Set());
  const customers = rows.filter((row) => !removedIds.has(row.id));
  const [confirming, setConfirming] = useState<CustomerListRow | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');

  function confirmDelete() {
    if (!confirming) return;
    const target = confirming;
    setError('');
    startTransition(async () => {
      const result = await deleteCustomerAction(target.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setRemovedIds((current) => new Set(current).add(target.id));
      setConfirming(null);
    });
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      {customers.map((customer) => (
        <div
          key={customer.id}
          className="flex items-center gap-1 border-b border-border/60 pr-1.5 last:border-0 hover:bg-accent/50"
        >
          <Link
            href={`/customers/${customer.id}`}
            className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-2.5 outline-none focus-visible:bg-accent"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{customer.displayName}</p>
              {customer.phone ? (
                <p className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{customer.phone}</p>
              ) : null}
            </div>
            <div className="hidden shrink-0 text-right sm:block">
              {customer.firstAddress ? (
                <p className="max-w-36 truncate text-xs text-muted-foreground sm:max-w-64">
                  {customer.firstAddress}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">{vi.customers.noSavedAddress}</p>
              )}
            </div>
          </Link>
          <button
            type="button"
            aria-label={`${vi.customers.deleteCustomer} ${customer.displayName}`}
            title={vi.customers.deleteCustomer}
            onClick={() => {
              setError('');
              setConfirming(customer);
            }}
            className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring active:bg-destructive/15"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      ))}
      {!customers.length ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">{emptyMessage}</p>
      ) : null}

      {confirming ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !pending) setConfirming(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={vi.customers.deleteCustomer}
            className="grid w-full max-w-sm grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border border-border bg-card p-4 shadow-lg"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">{vi.customers.deleteTitle}</p>
              <button
                type="button"
                aria-label={vi.common.cancel}
                disabled={pending}
                onClick={() => setConfirming(null)}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <p className="text-sm text-muted-foreground">{vi.customers.deleteListConfirm}</p>
            <p className="truncate text-sm font-medium text-foreground">{confirming.displayName}</p>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={pending}
                onClick={confirmDelete}
              >
                {vi.customers.confirmDelete}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => setConfirming(null)}
              >
                {vi.common.cancel}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
