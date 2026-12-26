'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { vi } from '@/lib/vi';
import { unlockWithPasscode } from '@/server/auth-actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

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
      className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Input
        type="password"
        aria-label={vi.auth.passcode}
        value={passcode}
        onChange={(event) => setPasscode(event.target.value)}
        autoComplete="current-password"
        autoFocus
        required
        placeholder={vi.auth.passcode}
        className="h-11 px-3 text-center text-lg tracking-[0.25em]"
      />
      <Input
        type="text"
        aria-label={vi.auth.deviceName}
        value={device}
        onChange={(event) => setDevice(event.target.value)}
        placeholder="Tên thiết bị — ví dụ: iPad của bếp"
        maxLength={60}
        className="h-11"
      />
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending || !passcode} className="h-11 w-full">
        {pending ? vi.auth.unlocking : vi.auth.unlock}
      </Button>
    </form>
  );
}
