'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import { resolveOrderLocationAction } from '@/server/actions/operations';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * Resolve an order's delivery location after creation: paste a Google Maps
 * link, enter a street address, or manually confirm what is already there.
 * Optionally saves the resolved location to the shared Address Book.
 */
export function ResolveLocationPanel({
  orderId,
  expectedVersion,
  currentText,
}: {
  orderId: string;
  expectedVersion: number;
  currentText: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(currentText);
  const [confirmManual, setConfirmManual] = useState(false);
  const [saveAs, setSaveAs] = useState('');
  const [error, setError] = useState('');

  function submit() {
    setError('');
    startTransition(async () => {
      const result = await resolveOrderLocationAction(orderId, {
        text: text.trim() === currentText.trim() ? '' : text,
        confirmManual,
        saveAsLocationName: saveAs,
        expectedVersion,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8"
        onClick={() => setOpen(true)}
      >
        Resolve location
      </Button>
    );
  }

  return (
    <div className="grid gap-2 rounded-md border border-border bg-card px-3 py-2.5">
      <Input
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Google Maps link or full street address"
        aria-label="Resolve location text"
        className="h-9 text-sm"
      />
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
        <input
          type="checkbox"
          checked={confirmManual}
          onChange={(event) => setConfirmManual(event.target.checked)}
          className="size-3.5 accent-primary"
        />
        I confirm this address is correct and usable for delivery
      </label>
      <Input
        value={saveAs}
        onChange={(event) => setSaveAs(event.target.value)}
        placeholder="Save to Address Book as… (optional)"
        aria-label="Save to Address Book as"
        className="h-9 text-sm"
      />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="button" size="sm" className="h-8" disabled={pending} onClick={submit}>
          {pending ? 'Saving…' : 'Save resolution'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8"
          disabled={pending}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
