'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { TriangleAlert } from 'lucide-react';

import { formatCents } from '@/lib/money';
import { formatDateTime, METHOD_LABELS } from '@/lib/labels';
import { recordPaymentAction, recordRefundAction } from '@/server/actions/operations';
import type { PaymentDto } from '@/server/dto';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { vi } from '@/lib/vi';
import { clearUnsavedWork, registerUnsavedWork } from '@/lib/unsaved-work';

const selectClass =
  'h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25';

const METHODS = ['cash', 'zelle', 'venmo', 'other'] as const;

type RefundTarget = {
  receiptId: string;
  method: (typeof METHODS)[number];
  refundableCents: number;
};

export function PaymentPanel({
  orderId,
  payments,
  totalCents,
  paidCents,
  disabled,
}: {
  orderId: string;
  payments: PaymentDto[];
  totalCents: number;
  paidCents: number;
  disabled: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash');
  const [refundTarget, setRefundTarget] = useState<RefundTarget | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState<(typeof METHODS)[number]>('cash');
  const [refundReason, setRefundReason] = useState('');
  const receiptKey = useRef(crypto.randomUUID());
  const refundKey = useRef(crypto.randomUUID());

  // Expose in-progress payment entry or mutations to the PWA update lifecycle.
  const paymentWork = pending || amount !== '' || refundTarget !== null;
  useEffect(() => {
    if (!paymentWork) return;
    registerUnsavedWork('paymentPanel', vi.pwa.unsavedPayment);
    return () => clearUnsavedWork('paymentPanel');
  }, [paymentWork]);

  const balance = totalCents - paidCents;
  const refundedAgainst = new Map<string, number>();
  for (const payment of payments) {
    if (payment.kind === 'refund' && payment.reversesId) {
      refundedAgainst.set(
        payment.reversesId,
        (refundedAgainst.get(payment.reversesId) ?? 0) + payment.cents,
      );
    }
  }

  function parseCents(value: string) {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }

  function openRefund(receipt: PaymentDto) {
    const refundable = receipt.cents - (refundedAgainst.get(receipt.id) ?? 0);
    setRefundTarget({ receiptId: receipt.id, method: receipt.method, refundableCents: refundable });
    setRefundAmount((refundable / 100).toFixed(2));
    setRefundMethod(receipt.method);
    setRefundReason('');
    setError('');
  }

  function submitReceipt() {
    setError('');
    const cents = parseCents(amount);
    if (!cents) {
      setError('Vui lòng nhập số tiền.');
      return;
    }
    startTransition(async () => {
      const result = await recordPaymentAction({
        orderId,
        amountCents: cents,
        method,
        idempotencyKey: receiptKey.current,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      receiptKey.current = crypto.randomUUID();
      setAmount('');
      router.refresh();
    });
  }

  function submitRefund() {
    setError('');
    if (!refundTarget) return;
    const cents = parseCents(refundAmount);
    if (!cents || !refundReason.trim()) {
      setError('Hoàn tiền cần có số tiền và lý do.');
      return;
    }
    startTransition(async () => {
      const result = await recordRefundAction({
        orderId,
        amountCents: cents,
        method: refundMethod,
        reason: refundReason,
        reversesId: refundTarget.receiptId,
        idempotencyKey: refundKey.current,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      refundKey.current = crypto.randomUUID();
      setRefundTarget(null);
      setRefundAmount('');
      setRefundReason('');
      router.refresh();
    });
  }

  const statusLabel =
    balance === 0
      ? { text: vi.orderDetail.paidInFull, className: 'text-success' }
      : paidCents > 0
        ? {
            text: `${vi.paymentStates.partial} — còn ${formatCents(balance)}`,
            className: 'text-warning',
          }
        : {
            text: `${vi.paymentStates.unpaid} — còn ${formatCents(balance)}`,
            className: 'text-destructive',
          };

  return (
    <section className="rounded-lg border border-border bg-card">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 className="text-sm font-semibold">{vi.orderDetail.payments}</h2>
        <span className={cn('text-xs font-medium', statusLabel.className)}>{statusLabel.text}</span>
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 px-4 py-3">
        <dl className="grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">{vi.orderDetail.totalLabel}</dt>
            <dd className="font-semibold tabular-nums">{formatCents(totalCents)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{vi.orderDetail.collectedLabel}</dt>
            <dd className="font-semibold tabular-nums">{formatCents(paidCents)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{vi.orderDetail.outstanding}</dt>
            <dd
              className={cn(
                'font-semibold tabular-nums',
                balance > 0 ? 'text-warning' : 'text-success',
              )}
            >
              {formatCents(balance)}
            </dd>
          </div>
        </dl>

        {payments.length ? (
          <ul className="divide-y divide-border/60 border-y border-border/60">
            {payments.map((payment) => {
              const refundable =
                payment.kind === 'receipt'
                  ? payment.cents - (refundedAgainst.get(payment.id) ?? 0)
                  : 0;
              return (
                <li
                  key={payment.id}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {payment.kind === 'refund'
                        ? `${vi.orderDetail.refund} qua ${METHOD_LABELS[payment.method]}`
                        : METHOD_LABELS[payment.method]}
                      <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
                        {formatDateTime(payment.receivedAt)}
                      </span>
                    </p>
                    {payment.reason ? (
                      <p className="truncate text-xs text-muted-foreground">{payment.reason}</p>
                    ) : null}
                    {payment.note ? (
                      <p className="truncate text-xs text-muted-foreground">{payment.note}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {payment.kind === 'receipt' && refundable > 0 && !disabled ? (
                      <button
                        type="button"
                        className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground outline-none hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => openRefund(payment)}
                      >
                        {vi.orderDetail.refund}
                      </button>
                    ) : null}
                    <span
                      className={cn(
                        'font-semibold tabular-nums',
                        payment.kind === 'refund' ? 'text-warning' : 'text-foreground',
                      )}
                    >
                      {payment.kind === 'refund' ? '−' : ''}
                      {formatCents(payment.cents)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{vi.orderDetail.noPayments}</p>
        )}

        {refundTarget ? (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 rounded-md border border-destructive/25 bg-destructive/5 p-3">
            <p className="text-sm font-medium">
              {vi.orderDetail.refundFor} {METHOD_LABELS[refundTarget.method]} — tối đa{' '}
              {formatCents(refundTarget.refundableCents)}
            </p>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                  $
                </span>
                <Input
                  value={refundAmount}
                  onChange={(event) => setRefundAmount(event.target.value)}
                  aria-label={vi.orderDetail.refund}
                  inputMode="decimal"
                  className="h-9 pl-6 tabular-nums"
                />
              </div>
              <select
                value={refundMethod}
                onChange={(event) =>
                  setRefundMethod(event.target.value as (typeof METHODS)[number])
                }
                aria-label={vi.orderDetail.refund}
                className={selectClass}
              >
                {METHODS.map((next) => (
                  <option key={next} value={next}>
                    {vi.orderDetail.refund} qua {METHOD_LABELS[next]}
                  </option>
                ))}
              </select>
            </div>
            <Input
              value={refundReason}
              onChange={(event) => setRefundReason(event.target.value)}
              aria-label={vi.orderDetail.refundReason}
              placeholder={vi.orderDetail.refundReason}
              className="h-9 text-sm"
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={pending}
                onClick={submitRefund}
              >
                {vi.orderDetail.refundSubmit}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setRefundTarget(null)}>
                {vi.common.cancel}
              </Button>
            </div>
          </div>
        ) : null}

        {!disabled && balance > 0 ? (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                  $
                </span>
                <Input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  aria-label={vi.orderDetail.amountLabel}
                  inputMode="decimal"
                  placeholder={(balance / 100).toFixed(2)}
                  className="h-10 pl-6 tabular-nums"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={() => setAmount((balance / 100).toFixed(2))}
              >
                {vi.orderDetail.fullBalance}
              </Button>
            </div>
            <div className="flex rounded-md border border-input p-0.5">
              {METHODS.map((next) => (
                <button
                  key={next}
                  type="button"
                  onClick={() => setMethod(next)}
                  className={cn(
                    'h-8 flex-1 rounded text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    method === next
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {vi.methods[next]}
                </button>
              ))}
            </div>
            <Button
              type="button"
              className="h-10 w-full"
              disabled={pending}
              onClick={submitReceipt}
            >
              {pending ? vi.common.saving : vi.orderDetail.recordPayment}
            </Button>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
