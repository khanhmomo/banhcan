import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { auth } from '@/auth';
import { signInWithGoogle } from '@/server/auth/actions';
import { getServerEnv } from '@/lib/env';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Sign in' };

export const dynamic = 'force-dynamic';

export default async function SignInPage() {
  const session = await auth();
  if (session?.user?.id) redirect('/orders');
  const env = getServerEnv();
  const googleConfigured = Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 shadow-sm">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-primary text-xl font-black text-primary-foreground">
          BC
        </div>
        <h1 className="mt-5 text-2xl font-black tracking-tight text-foreground">Bánh Căn Ops</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Internal restaurant operations. Sign in with an authorized Google account. Access is
          limited to allowlisted team members.
        </p>
        {googleConfigured ? (
          <form action={signInWithGoogle} className="mt-6">
            <Button type="submit" className="h-12 w-full rounded-xl text-base font-bold">
              Continue with Google
            </Button>
          </form>
        ) : (
          <div className="mt-6 rounded-2xl border border-warning/40 bg-warning/30 p-4 text-sm font-semibold text-foreground">
            Authentication is not configured. Set AUTH_SECRET, AUTH_GOOGLE_ID and
            AUTH_GOOGLE_SECRET in the server environment. Access fails closed until then.
          </div>
        )}
      </div>
    </main>
  );
}
