'use client';

import { useState, useTransition } from 'react';

import { vi } from '@/lib/vi';
import { AddressAutocompleteInput } from '@/components/operations/address-autocomplete-input';
import { setDeliveryOriginAction } from '@/server/actions/operations';

export function OriginPanel({ current }: { current: string | null }) {
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <section className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
        {vi.settings.originTitle}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 px-4 py-3">
        <p className="text-xs text-muted-foreground">{vi.settings.originBody}</p>
        <p className="text-sm">
          <span className="font-medium text-foreground">{vi.settings.originCurrent}: </span>
          {current ? (
            <span className="text-foreground">{current}</span>
          ) : (
            <span className="text-amber-700">{vi.settings.originEmpty}</span>
          )}
        </p>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return;
            setError(null);
            setMessage(null);
            startTransition(async () => {
              const result = await setDeliveryOriginAction({ text });
              if (result.ok) {
                setMessage(
                  result.verified === false
                    ? vi.settings.originSavedUnverified
                    : vi.settings.originSaved,
                );
                setText('');
              } else {
                setError(result.error);
              }
            });
          }}
        >
          <AddressAutocompleteInput
            value={text}
            onChange={setText}
            placeholder={vi.settings.originPlaceholder}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <button
            type="submit"
            disabled={pending || !text.trim()}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {vi.settings.originSave}
          </button>
        </form>
        {message ? <p className="text-xs font-medium text-success">{message}</p> : null}
        {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
      </div>
    </section>
  );
}
