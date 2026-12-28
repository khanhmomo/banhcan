'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Phone } from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatCents } from '@/lib/money';
import { formatBusinessDate, METHOD_LABELS } from '@/lib/labels';
import { vi } from '@/lib/vi';
import { recordPaymentAction, recordTipAction } from '@/server/actions/operations';

export type ReceivableRow = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  businessDate: string;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  delivered: boolean;
};

const METHODS = ['cash', 'zelle'] as const;

export function ReceivablesList({ rows }: { rows: ReceivableRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [openId, setOpenId] = useState<string | null>(null);
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash');
  const [key, setKey] = useState('');
  const [error, setError] = useState<Record<string, string>>({});
  const totalCents = rows.reduce((sum, row) => sum + row.balanceCents, 0);

  const [tipAmount, setTipAmount] = useState('');
  const [tipMethod, setTipMethod] = useState<(typeof METHODS)[number] | null>(null);

  function openConfirm(row: ReceivableRow) {
    setOpenId(row.orderId);
    setMethod('cash');
    setTipAmount('');
    setTipMethod(null);
    // One idempotency key per confirmation attempt — repeated presses replay
    // the same logical payment rather than double-charging the customer.
    setKey(crypto.randomUUID());
  }

  function parseCents(value: string) {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }

  function confirmPayment(row: ReceivableRow) {
    startTransition(async () => {
      const result = await recordPaymentAction({
        orderId: row.orderId,
        amountCents: row.balanceCents,
        method,
        idempotencyKey: key,
      });
      if (!result.ok) {
        setError((prev) => ({ ...prev, [row.orderId]: result.error }));
        return;
      }
      // Optional tip recorded as its own independent event — never part of
      // the order balance. Idempotency key derives from the payment attempt
      // so retries cannot duplicate it.
      const tipCents = parseCents(tipAmount);
      if (tipCents > 0) {
        const tipResult = await recordTipAction({
          orderId: row.orderId,
          amountCents: tipCents,
          method: tipMethod ?? method,
          idempotencyKey: `${key}-tip`,
        });
        if (!tipResult.ok) {
          setError((prev) => ({ ...prev, [row.orderId]: tipResult.error }));
          return;
        }
      }
      setOpenId(null);
      router.refresh();
    });
  }

  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between rounded-lg border border-warning/50 bg-warning/10 px-4 py-3">
        <span className="text-sm font-medium text-foreground">
          {rows.length} {vi.receivables.ordersCount ?? 'đơn'}
        </span>
        <span className="text-lg font-bold text-warning tabular-nums">{formatCents(totalCents)}</span>
      </div>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
        {rows.map((row) => (
          <li key={row.orderId} className="rounded-lg border border-border bg-card px-4 py-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{row.customerName}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {row.orderNumber} · {formatBusinessDate(row.businessDate)}
                  {row.delivered ? ` · ${vi.receivables?.deliveredLabel ?? 'đã giao'}` : ''}
                </p>
                <p className="mt-1 text-xs tabular-nums">
                  {vi.receivables?.totalLabel ?? 'Tổng'} {formatCents(row.totalCents)} ·{' '}
                  {vi.receivables?.paidLabel ?? 'Đã thu'} {formatCents(row.paidCents)} ·{' '}
                  <span className="font-bold text-warning">
                    {vi.receivables?.remainingLabel ?? 'Còn'} {formatCents(row.balanceCents)}
                  </span>
                </p>
              </div>
              {row.customerPhone ? (
                <a
                  href={`tel:${row.customerPhone}`}
                  aria-label={row.customerPhone}
                  className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground"
                >
                  <Phone className="size-4" aria-hidden />
                </a>
              ) : null}
            </div>
            {error[row.orderId] ? (
              <p className="mt-1.5 text-xs font-medium text-destructive">{error[row.orderId]}</p>
            ) : null}
            {openId === row.orderId ? (
              <div className="mt-2 rounded-lg border border-success/40 bg-success/5 px-3 py-2.5">
                <p className="text-xs font-medium">
                  {vi.receivables?.confirmQuestion ?? 'Xác nhận đã thu'} {formatCents(row.balanceCents)}?
                </p>
                <div className="mt-1.5 flex gap-1.5">
                  {METHODS.map((candidate) => (
                    <button
                      key={candidate}
                      type="button"
                      onClick={() => setMethod(candidate)}
                      className={cn(
                        'h-9 flex-1 rounded-md border text-xs font-medium',
                        method === candidate
                          ? 'border-success bg-success text-white'
                          : 'border-border bg-card',
                      )}
                    >
                      {METHOD_LABELS[candidate]}
                    </button>
                  ))}
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <label className="shrink-0 text-xs font-medium text-muted-foreground" htmlFor={`tip-${row.orderId}`}>
                    Tip ($)
                  </label>
                  <input
                    id={`tip-${row.orderId}`}
                    type="text"
                    inputMode="decimal"
                    value={tipAmount}
                    onChange={(event) => setTipAmount(event.target.value)}
                    placeholder="0"
                    className="h-9 w-20 rounded-md border border-input bg-card px-2 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  {parseCents(tipAmount) > 0 ? (
                    <span className="flex flex-1 gap-1">
                      {METHODS.map((candidate) => (
                        <button
                          key={candidate}
                          type="button"
                          onClick={() => setTipMethod(candidate)}
                          className={cn(
                            'h-9 flex-1 rounded-md border text-[11px] font-medium',
                            (tipMethod ?? method) === candidate
                              ? 'border-amber-500 bg-amber-500 text-white'
                              : 'border-border bg-card',
                          )}
                        >
                          {METHOD_LABELS[candidate]}
                        </button>
                      ))}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => confirmPayment(row)}
                    className="flex h-10 flex-1 items-center justify-center gap-1 rounded-md bg-success text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Check className="size-3.5" aria-hidden />
                    {vi.receivables?.confirmPaid ?? 'Xác nhận đã thu tiền'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenId(null)}
                    className="h-10 rounded-md border border-border px-3 text-xs font-medium"
                  >
                    {vi.common.cancel}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => openConfirm(row)}
                  className="h-10 flex-1 rounded-md bg-primary text-xs font-bold text-primary-foreground disabled:opacity-50"
                >
                  {vi.receivables?.confirmPaid ?? 'Xác nhận đã thu tiền'}
                </button>
                <Link
                  href={`/orders/${row.orderId}`}
                  className="flex h-10 items-center rounded-md border border-border px-3 text-xs font-medium"
                >
                  {vi.receivables?.viewOrder ?? 'Xem đơn'}
                </Link>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
