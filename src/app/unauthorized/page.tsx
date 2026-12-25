import type { Metadata } from 'next';
import Link from 'next/link';

import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Access denied' };

export default function UnauthorizedPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 text-center shadow-sm">
        <h1 className="text-2xl font-black tracking-tight text-foreground">Access denied</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Your account is signed in but does not have the role required for this area. Contact the
          owner if you need access.
        </p>
        <Button asChild className="mt-6 h-12 w-full rounded-xl text-base font-bold">
          <Link href="/orders">Back to orders</Link>
        </Button>
      </div>
    </main>
  );
}
