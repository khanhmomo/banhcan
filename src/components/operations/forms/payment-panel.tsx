'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { TriangleAlert } from 'lucide-react';

import { formatCents } from '@/lib/money';
import { formatDateTime, METHOD_LABELS } from '@/lib/labels';
import { recordPaymentAction, recordRefundAction } from '@/server/actions/operations';
import type { PaymentDto } from '@/server/dto';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const inputClass = 'h-12 rounded-xl bg-background text-base';

export function PaymentPanel({
  orderId,
  payments,
  totalCents,
  paidCents,
  canRefund,
  disabled,
}: {
  orderId: string;
  payments: PaymentDto[];
  totalCents: number;
  paidCents: number;
  canRefund: boolean;
  disabled: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'zelle' | 'venmo' | 'other'>('cash');
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const receiptKey = useRef(crypto.randomUUID());
  const refundKey = useRef(crypto.randomUUID());

  const balance = totalCents - paidCents;

  function parseCents(value: string) {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }

  function submitReceipt() {
    setError('');
    const cents = parseCents(amount);
    if (!cents) {
      setError('Enter a payment amount');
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
    const cents = parseCents(refundAmount);
    if (!cents || !refundReason.trim()) {
      setError('Refunds require an amount and a reason');
      return;
    }
    startTransition(async () => {
      const result = await recordRefundAction({
        orderId,
        amountCents: cents,
        method: 'cash',
        reason: refundReason,
        idempotencyKey: refundKey.current,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      refundKey.current = crypto.randomUUID();
      setRefundAmount('');
      setRefundReason('');
      setRefundOpen(false);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span>Payments</span>
          {balance === 0 ? (
            <Badge variant="success">Paid in full</Badge>
          ) : paidCents > 0 ? (
            <Badge variant="warning">Partial · {formatCents(balance)} due</Badge>
          ) : (
            <Badge variant="destructive">Unpaid · {formatCents(balance)} due</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-muted/50 p-3">
            <p className="text-xs font-bold text-muted-foreground">Total</p>
            <p className="font-black">{formatCents(totalCents)}</p>
          </div>
          <div className="rounded-xl bg-muted/50 p-3">
            <p className="text-xs font-bold text-muted-foreground">Collected</p>
            <p className="font-black">{formatCents(paidCents)}</p>
          </div>
          <div className="rounded-xl bg-muted/50 p-3">
            <p className="text-xs font-bold text-muted-foreground">Balance</p>
            <p className="font-black">{formatCents(balance)}</p>
          </div>
        </div>

        {payments.length ? (
          <ul className="grid gap-2">
            {payments.map((payment) => (
              <li
                key={payment.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-bold">
                    {payment.kind === 'refund' ? 'Refund' : METHOD_LABELS[payment.method]} ·{' '}
                    {formatDateTime(payment.receivedAt)}
                  </p>
                  {payment.reason ? (
                    <p className="truncate text-xs text-muted-foreground">{payment.reason}</p>
                  ) : null}
                  {payment.note ? (
                    <p className="truncate text-xs text-muted-foreground">{payment.note}</p>
                  ) : null}
                </div>
                <span
                  className={cn(
                    'font-black',
                    payment.kind === 'refund' ? 'text-destructive' : 'text-foreground',
                  )}
                >
                  {payment.kind === 'refund' ? '−' : ''}
                  {formatCents(payment.cents)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
        )}

        {!disabled && balance > 0 ? (
          <div className="grid gap-3 rounded-2xl border border-border bg-muted/30 p-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <label className="grid gap-1 text-sm font-bold">
                Amount ($)
                <Input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  className={inputClass}
                  inputMode="decimal"
                  placeholder={(balance / 100).toFixed(2)}
                />
              </label>
              <Button
                type="button"
                variant="outline"
                className="h-12 self-end rounded-xl font-bold"
                onClick={() => setAmount((balance / 100).toFixed(2))}
              >
                Full balance
              </Button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['cash', 'zelle', 'venmo', 'other'] as const).map((next) => (
                <Button
                  key={next}
                  type="button"
                  variant={method === next ? 'default' : 'outline'}
                  className="h-11 rounded-xl px-1 text-xs font-bold capitalize"
                  onClick={() => setMethod(next)}
                >
                  {next}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              className="h-13 rounded-xl py-3 text-base font-black"
              disabled={pending}
              onClick={submitReceipt}
            >
              {pending ? 'Recording…' : 'Record payment'}
            </Button>
          </div>
        ) : null}

        {canRefund && paidCents > 0 ? (
          <div>
            {!refundOpen ? (
              <Button
                type="button"
                variant="outline"
                className="h-11 rounded-xl text-sm font-bold text-destructive"
                onClick={() => setRefundOpen(true)}
              >
                Issue refund
              </Button>
            ) : (
              <div className="grid gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
                <label className="grid gap-1 text-sm font-bold">
                  Refund amount ($)
                  <Input
                    value={refundAmount}
                    onChange={(event) => setRefundAmount(event.target.value)}
                    className={inputClass}
                    inputMode="decimal"
                  />
                </label>
                <label className="grid gap-1 text-sm font-bold">
                  Reason (required)
                  <Input
                    value={refundReason}
                    onChange={(event) => setRefundReason(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    className="h-11 rounded-xl font-bold"
                    disabled={pending}
                    onClick={submitRefund}
                  >
                    Confirm refund
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 rounded-xl font-bold"
                    onClick={() => setRefundOpen(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {error ? (
          <div className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm font-bold text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
