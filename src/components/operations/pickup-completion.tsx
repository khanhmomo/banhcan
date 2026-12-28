'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatCents } from '@/lib/money';
import { vi } from '@/lib/vi';
import { completePickupOrderAction } from '@/server/actions/operations';
import { PaidConfirmPanel } from '@/components/operations/paid-confirm-panel';

export type PickupRow = {
  id: string;
  orderNumber: string;
  customerName: string;
  version: number;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
};

type Mode = 'choose' | 'paid' | 'unpaid';

/**
 * "Bàn giao cho khách" — pickup completion directly from the order card.
 * Only rendered when the order is fully packed; the service re-validates
 * packaging, state, and version atomically. Payment reuses the exact
 * delivery-completion semantics: collect the outstanding balance once,
 * never duplicate on prepaid orders, optional independently-methoded tip.
 */
export function PickupCompletionButton({ row }: { row: PickupRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('choose');
  const [method, setMethod] = useState<'cash' | 'zelle'>('cash');
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const prepaid = row.balanceCents <= 0;

  function openDialog() {
    setKey(crypto.randomUUID());
    setMode('choose');
    setMethod('cash');
    setError(null);
    setOpen(true);
  }

  function submit(outcome: 'picked_up_paid' | 'picked_up_unpaid', tipCents = 0, tipMethod?: 'cash' | 'zelle') {
    setError(null);
    startTransition(async () => {
      const result = await completePickupOrderAction({
        orderId: row.id,
        outcome,
        paymentMethod: outcome === 'picked_up_paid' ? method : undefined,
        tipCents: tipCents > 0 ? tipCents : undefined,
        tipMethod: tipCents > 0 ? tipMethod : undefined,
        expectedVersion: row.version,
        idempotencyKey: key,
      });
      if (!result.ok) {
        setError(result.error ?? 'Có lỗi xảy ra');
      } else {
        setOpen(false);
      }
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openDialog();
        }}
        className="flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-success text-xs font-bold text-white outline-none transition-colors hover:bg-success/90 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Check className="size-4" aria-hidden />
        {vi.pickup.handover}
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={vi.pickup.dialogTitle}
            className="w-full max-w-sm rounded-lg border border-border bg-card p-4 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold">{vi.pickup.dialogTitle}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {row.customerName} · #{row.orderNumber.split('-').pop()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={vi.common.cancel}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>

            {/* money summary */}
            <div className="mt-3 space-y-1 rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{vi.orders.columns.total}</span>
                <span className="font-medium">{formatCents(row.totalCents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{vi.receivables.paidLabel}</span>
                <span className="font-medium text-success">{formatCents(row.paidCents)}</span>
              </div>
              <div className="flex justify-between border-t border-border/60 pt-1">
                <span className="text-muted-foreground">{vi.orders.columns.balance}</span>
                <span className={cn('font-bold', row.balanceCents > 0 ? 'text-warning' : 'text-success')}>
                  {row.balanceCents > 0 ? formatCents(row.balanceCents) : '—'}
                </span>
              </div>
            </div>

            {error ? (
              <p className="mt-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive">
                {error}
              </p>
            ) : null}

            <div className="mt-3">
              {mode === 'choose' ? (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setMode('paid')}
                    className="flex h-11 w-full items-center justify-center gap-1.5 rounded-md bg-success text-xs font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <Check className="size-4" aria-hidden />
                    {prepaid ? vi.pickup.completePrepaid : vi.pickup.completePaid}
                  </button>
                  {!prepaid ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setMode('unpaid')}
                      className="h-11 w-full rounded-md border border-amber-500 bg-amber-50 text-xs font-bold text-amber-800 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      {vi.pickup.completeUnpaid}
                    </button>
                  ) : null}
                </div>
              ) : mode === 'paid' ? (
                <PaidConfirmPanel
                  orderId={row.id}
                  balanceCents={row.balanceCents}
                  confirmLabel={prepaid ? vi.pickup.completePrepaid : vi.pickup.completePaid}
                  method={method}
                  pending={pending}
                  onMethodChange={setMethod}
                  onConfirm={(tipCents, tipMethod) => submit('picked_up_paid', tipCents, tipMethod)}
                  onCancel={() => setMode('choose')}
                />
              ) : (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2">
                  <p className="text-xs font-medium text-amber-900">
                    {vi.pickup.unpaidNote}
                    {row.balanceCents > 0 ? ` Còn thu ${formatCents(row.balanceCents)}.` : ''}
                  </p>
                  <div className="mt-1.5 flex gap-1.5">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => submit('picked_up_unpaid')}
                      className="h-10 flex-1 rounded-md bg-amber-600 text-xs font-bold text-white disabled:opacity-50"
                    >
                      {vi.pickup.completeUnpaid}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('choose')}
                      className="h-10 rounded-md border border-border px-3 text-xs font-medium"
                    >
                      {vi.common.cancel ?? 'Hủy'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
