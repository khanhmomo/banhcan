'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { TriangleAlert } from 'lucide-react';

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
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11 rounded-xl font-bold"
          disabled={pending}
          onClick={duplicate}
        >
          Duplicate order
        </Button>
        {!cancelOpen ? (
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl font-bold text-destructive"
            onClick={() => setCancelOpen(true)}
          >
            Cancel order
          </Button>
        ) : null}
      </div>
      {cancelOpen ? (
        <div className="grid gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
          <label className="grid gap-1 text-sm font-bold">
            Cancellation reason (required)
            <Input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="h-12 rounded-xl bg-background"
            />
          </label>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              className="h-11 rounded-xl font-bold"
              disabled={pending || !reason.trim()}
              onClick={cancel}
            >
              Confirm cancellation
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-xl font-bold"
              onClick={() => setCancelOpen(false)}
            >
              Keep order
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <div className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm font-bold text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </div>
      ) : null}
    </div>
  );
}
