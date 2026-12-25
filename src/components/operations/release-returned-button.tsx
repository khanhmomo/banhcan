'use client';

import { useState, useTransition } from 'react';

import { vi } from '@/lib/vi';
import { releaseReturnedOrderAction } from '@/server/actions/operations';

export function ReleaseReturnedButton({ orderId }: { orderId: string }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (done) {
    return <span className="text-xs font-medium text-success">{vi.trips.released}</span>;
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await releaseReturnedOrderAction(orderId);
            if (result.ok) setDone(true);
            else setError(result.error);
          })
        }
        className="rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent/50 disabled:opacity-50"
      >
        {vi.trips.releaseToQueue}
      </button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
