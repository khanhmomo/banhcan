'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { vi } from '@/lib/vi';
import { deleteTripsAction } from '@/server/actions/operations';

export function DeleteTripButton({ tripId }: { tripId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-destructive"
      >
        {vi.trips.deleteTrip}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">{vi.trips.deleteTripConfirm}</span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError('');
            const result = await deleteTripsAction([tripId]);
            if (!result.ok) {
              setError(result.error);
              return;
            }
            router.refresh();
          })
        }
        className="rounded-md bg-destructive px-2 py-1 text-xs font-semibold text-white hover:bg-destructive/90 disabled:opacity-50"
      >
        {vi.trips.deleteTrip}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => setConfirming(false)}
        className="rounded-md border border-border px-2 py-1 text-xs font-medium"
      >
        {vi.common.cancel}
      </button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
