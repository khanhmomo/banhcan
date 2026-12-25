import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { auth } from '@/auth';
import { signInWithGoogle, signInWithTestCredentials } from '@/server/auth/actions';
import { getServerEnv } from '@/lib/env';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Sign in' };

export const dynamic = 'force-dynamic';

export default async function SignInPage() {
  const session = await auth();
  if (session?.user?.id) redirect('/orders');
  const env = getServerEnv();
  const googleConfigured = Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET);
  const testMode =
    process.env.NODE_ENV !== 'production' && Boolean(env.AUTH_TEST_MODE?.includes(':'));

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
            Authentication is not configured. Set AUTH_SECRET, AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET
            in the server environment. Access fails closed until then.
          </div>
        )}
        {testMode ? (
          <form
            action={signInWithTestCredentials}
            className="mt-4 grid gap-2 rounded-2xl border border-dashed border-warning/60 bg-warning/15 p-4"
          >
            <p className="text-xs font-black tracking-wide text-warning-foreground uppercase">
              Test sign-in — non-production only
            </p>
            <input
              name="email"
              type="email"
              required
              placeholder="Test email"
              aria-label="Test email"
              className="h-11 rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <input
              name="password"
              type="password"
              required
              placeholder="Test password"
              aria-label="Test password"
              className="h-11 rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <Button type="submit" variant="outline" className="h-11 rounded-xl text-sm font-bold">
              Sign in as test user
            </Button>
          </form>
        ) : null}
      </div>
    </main>
  );
}
