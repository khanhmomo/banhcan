'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { unlockWithPasscode } from '@/server/auth-actions';
import { Button } from '@/components/ui/button';

export function PasscodeForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [passcode, setPasscode] = useState('');
  const [device, setDevice] = useState('');

  function submit() {
    setError('');
    startTransition(async () => {
      const result = await unlockWithPasscode(passcode, device);
      if (!result.ok) {
        setError(result.error);
        setPasscode('');
        return;
      }
      router.replace('/orders');
      router.refresh();
    });
  }

  return (
    <form
      className="mt-6 grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label className="grid gap-1 text-sm font-bold">
        Passcode
        <input
          type="password"
          value={passcode}
          onChange={(event) => setPasscode(event.target.value)}
          autoComplete="current-password"
          inputMode="text"
          autoFocus
          required
          className="h-14 rounded-xl border border-input bg-background px-4 text-center text-2xl font-black tracking-[0.3em] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      <label className="grid gap-1 text-sm font-bold">
        Device name (optional)
        <input
          type="text"
          value={device}
          onChange={(event) => setDevice(event.target.value)}
          placeholder="Kitchen iPad, Mom's phone…"
          maxLength={60}
          className="h-12 rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      {error ? (
        <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm font-bold text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={pending || !passcode}
        className="h-14 rounded-xl text-lg font-black"
      >
        {pending ? 'Unlocking…' : 'Unlock'}
      </Button>
    </form>
  );
}
