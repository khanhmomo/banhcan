'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatCents } from '@/lib/money';
import { vi } from '@/lib/vi';

/**
 * Payment collection confirm panel shared by delivery trip completion and
 * customer pickup completion: exact-balance collection with Cash/Zelle and an
 * optional independently-methoded tip. Never duplicates payment on prepaid
 * orders — the service simply records no receipt.
 */

export function PaidConfirmPanel({
  orderId,
  balanceCents,
  confirmLabel,
  method,
  pending,
  onMethodChange,
  onConfirm,
  onCancel,
}: {
  orderId: string;
  balanceCents: number;
  confirmLabel: string;
  method: 'cash' | 'zelle';
  pending: boolean;
  onMethodChange: (method: 'cash' | 'zelle') => void;
  onConfirm: (tipCents: number, tipMethod: 'cash' | 'zelle') => void;
  onCancel: () => void;
}) {
  // Tip entry is optional and compact: a single amount field defaulting to
  // zero, method defaulting to the order payment method but independently
  // changeable — order payment and tip may use different methods.
  const [tipAmount, setTipAmount] = useState('');
  const [tipMethod, setTipMethod] = useState<'cash' | 'zelle'>(method);

  // keep the tip method in sync when the driver switches the payment method,
  // unless they explicitly chose a different tip method
  const [tipMethodTouched, setTipMethodTouched] = useState(false);
  const effectiveTipMethod = tipMethodTouched ? tipMethod : method;

  function parseCents(value: string) {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }

  return (
    <div className="rounded-lg border border-success/40 bg-success/5 px-2.5 py-2">
      <p className="text-xs font-medium">
        {balanceCents > 0
          ? `${vi.trips.collectPaymentTitle} ${formatCents(balanceCents)}?`
          : vi.trips.alreadyPaidNoDuplicate}
      </p>
      {balanceCents > 0 ? (
        <div className="mt-1.5 flex gap-1.5">
          {(['cash', 'zelle'] as const).map((candidate) => (
            <button
              key={candidate}
              type="button"
              onClick={() => onMethodChange(candidate)}
              className={cn(
                'h-9 flex-1 rounded-md border text-xs font-medium',
                method === candidate
                  ? 'border-success bg-success text-white'
                  : 'border-border bg-card',
              )}
            >
              {candidate === 'cash' ? 'Tiền mặt' : 'Zelle'}
            </button>
          ))}
        </div>
      ) : null}

      {/* optional tip — defaults to zero, never part of the order balance */}
      <div className="mt-2 flex items-center gap-1.5 border-t border-success/20 pt-2">
        <label className="shrink-0 text-xs font-medium text-muted-foreground" htmlFor={`tip-${orderId}`}>
          {vi.tips?.label ?? 'Tip'} ($)
        </label>
        <input
          id={`tip-${orderId}`}
          type="text"
          inputMode="decimal"
          value={tipAmount}
          onChange={(event) => setTipAmount(event.target.value)}
          placeholder="0"
          className="h-9 w-20 rounded-md border border-input bg-card px-2 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {parseCents(tipAmount) > 0 ? (
          <span className="flex flex-1 gap-1">
            {(['cash', 'zelle'] as const).map((candidate) => (
              <button
                key={candidate}
                type="button"
                onClick={() => {
                  setTipMethod(candidate);
                  setTipMethodTouched(true);
                }}
                className={cn(
                  'h-9 flex-1 rounded-md border text-[11px] font-medium',
                  effectiveTipMethod === candidate
                    ? 'border-amber-500 bg-amber-500 text-white'
                    : 'border-border bg-card',
                )}
              >
                {candidate === 'cash' ? 'Tiền mặt' : 'Zelle'}
              </button>
            ))}
          </span>
        ) : null}
      </div>

      <div className="mt-1.5 flex gap-1.5">
        <button
          type="button"
          disabled={pending}
          onClick={() => onConfirm(parseCents(tipAmount), effectiveTipMethod)}
          className="flex h-10 flex-1 items-center justify-center gap-1 rounded-md bg-success text-xs font-bold text-white disabled:opacity-50"
        >
          <Check className="size-3.5" aria-hidden />
          {confirmLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-10 rounded-md border border-border px-3 text-xs font-medium"
        >
          {vi.common.cancel ?? 'Hủy'}
        </button>
      </div>
    </div>
  );
}
