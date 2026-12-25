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
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 shadow-sm">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-primary text-xl font-black text-primary-foreground">
          BC
        </div>
        <h1 className="mt-5 text-2xl font-black tracking-tight text-foreground">Bánh Căn Ops</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Internal family operations. Enter the shared passcode to unlock this device. It stays
          unlocked for 30 days.
        </p>
        {configured ? (
          <PasscodeForm />
        ) : (
          <div className="mt-6 rounded-2xl border border-warning/40 bg-warning/30 p-4 text-sm font-semibold text-foreground">
            Access control is not configured. The owner must set ACCESS_PASSCODE and SESSION_SECRET
            in the server environment. Access fails closed until then.
          </div>
        )}
      </div>
    </main>
  );
}
