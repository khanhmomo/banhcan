'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { TriangleAlert } from 'lucide-react';

import { vi } from '@/lib/vi';
import { cancelOrderAction, duplicateOrderAction } from '@/server/actions/operations';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function OrderActions({
  orderId,
  version,
  state,
}: {
  orderId: string;
  version: number;
  state: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');

  function duplicate() {
    setError('');
    startTransition(async () => {
      const result = await duplicateOrderAction(orderId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/orders/${result.id}`);
    });
  }

  function cancel() {
    setError('');
    startTransition(async () => {
      const result = await cancelOrderAction(orderId, version, reason);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCancelOpen(false);
      router.refresh();
    });
  }

  if (state !== 'open') return null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={duplicate}>
          {vi.orders.duplicate}
        </Button>
        {!cancelOpen ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:bg-destructive/10"
            onClick={() => setCancelOpen(true)}
          >
            {vi.orders.cancelOrder}
          </Button>
        ) : null}
      </div>
      {cancelOpen ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 rounded-md border border-destructive/25 bg-destructive/5 p-3">
          <Input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={vi.orders.cancelReasonPlaceholder}
            aria-label={vi.orders.cancelReason}
            className="h-9 text-sm"
          />
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={pending || !reason.trim()}
              onClick={cancel}
            >
              {vi.orders.cancelOrder}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setCancelOpen(false)}>
              {vi.common.back}
            </Button>
          </div>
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
  );
}
