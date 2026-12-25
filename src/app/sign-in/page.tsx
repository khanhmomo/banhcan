import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { PasscodeForm } from '@/app/sign-in/passcode-form';
import { getServerEnv } from '@/lib/env';
import { getSession } from '@/server/session';

export const metadata: Metadata = { title: 'Unlock' };

export const dynamic = 'force-dynamic';

export default async function SignInPage() {
  const session = await getSession();
  if (session) redirect('/orders');
  const env = getServerEnv();
  const configured = Boolean(env.ACCESS_PASSCODE && env.SESSION_SECRET);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
            BC
          </span>
          <span className="text-lg font-semibold tracking-tight text-foreground">Bánh Căn Ops</span>
        </div>
        {configured ? (
          <>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Unlock this device
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Enter the shared passcode. The device stays unlocked for 30 days.
            </p>
            <PasscodeForm />
          </>
        ) : (
          <div className="rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-foreground">
            Access control is not configured. The owner must set{' '}
            <code className="text-xs">ACCESS_PASSCODE</code> and{' '}
            <code className="text-xs">SESSION_SECRET</code> in the server environment.
          </div>
        )}
      </div>
    </main>
  );
}
