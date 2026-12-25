'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { LogOut, TriangleAlert } from 'lucide-react';

import { operationsNavItems } from '@/config/navigation';
import { businessDate } from '@/domain/operations';
import { cn } from '@/lib/utils';
import { signOutAction } from '@/server/auth/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export type ShellIntegrationStatus = {
  database: boolean;
  auth: boolean;
  mapsServer: boolean;
  mapsBrowser: boolean;
  timeZone: string;
};

export type ShellUser = {
  displayName: string;
  email: string;
  roles: string[];
};

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Brand() {
  return (
    <Link
      href="/orders"
      className="group flex min-h-11 items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-base font-black tracking-tight text-primary-foreground shadow-sm">
        BC
      </span>
      <span className="min-w-0">
        <span className="block truncate text-base font-black tracking-tight text-foreground">
          Bánh Căn Ops
        </span>
        <span className="block text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          Restaurant operations
        </span>
      </span>
    </Link>
  );
}

function BusinessDateControlInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const paramDate = searchParams.get('date');
  const value = paramDate ?? businessDate(new Date().toISOString());

  function navigate(nextDate: string) {
    if (!nextDate) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set('date', nextDate);
    router.replace(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="flex items-end gap-2">
      <label className="grid flex-1 gap-1 text-xs font-bold text-muted-foreground">
        Business date
        <Input
          type="date"
          aria-label="Business date"
          value={value}
          onChange={(event) => navigate(event.target.value)}
          className="bg-background"
        />
      </label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-11 rounded-xl px-3"
        onClick={() => navigate(businessDate(new Date().toISOString()))}
      >
        Today
      </Button>
    </div>
  );
}

function BusinessDateControl() {
  return (
    <Suspense fallback={<div className="h-16 rounded-xl bg-muted/40" />}>
      <BusinessDateControlInner />
    </Suspense>
  );
}

function UserCard({ user }: { user: ShellUser }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <p className="truncate text-sm font-black text-foreground">{user.displayName}</p>
      <p className="truncate text-xs text-muted-foreground">{user.email}</p>
      <p className="mt-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {user.roles.join(' · ')}
      </p>
      <form action={signOutAction} className="mt-3">
        <Button type="submit" variant="outline" size="sm" className="h-10 w-full rounded-xl">
          <LogOut className="size-4" aria-hidden />
          Sign out
        </Button>
      </form>
    </section>
  );
}

function ConfigurationWarning({ status }: { status: ShellIntegrationStatus }) {
  if (status.database && status.auth) return null;
  return (
    <section className="rounded-2xl border border-warning/40 bg-warning/30 p-4 text-sm">
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div>
          <h2 className="font-black">Configuration incomplete</h2>
          <p className="mt-1 leading-5 text-muted-foreground">
            {!status.database ? 'MongoDB is not configured. ' : ''}
            {!status.auth ? 'Google sign-in is not configured. ' : ''}
            Operations fail closed until the owner completes setup.
          </p>
        </div>
      </div>
    </section>
  );
}

export function AppShell({
  children,
  user,
  integrationStatus,
}: {
  children: React.ReactNode;
  user: ShellUser;
  integrationStatus: ShellIntegrationStatus;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-3 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <div className="mx-auto flex min-h-dvh w-full max-w-[1600px]">
        <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 flex-col gap-5 overflow-y-auto border-r border-border bg-sidebar px-5 py-6 lg:flex">
          <Brand />
          <BusinessDateControl />
          <nav aria-label="Operations" className="grid gap-1.5">
            {operationsNavItems.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-bold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <Icon className="size-5 shrink-0" aria-hidden />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto grid gap-3">
            <ConfigurationWarning status={integrationStatus} />
            <UserCard user={user} />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-border bg-background/90 px-4 py-3 backdrop-blur lg:hidden">
            <div className="flex items-center justify-between gap-3">
              <Brand />
              <form action={signOutAction}>
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  className="h-10 rounded-xl px-3"
                  aria-label="Sign out"
                >
                  <LogOut className="size-4" aria-hidden />
                </Button>
              </form>
            </div>
            <div className="mt-3">
              <BusinessDateControl />
            </div>
            <ConfigurationWarning status={integrationStatus} />
          </header>
          <main
            id="main-content"
            className="min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pb-10"
          >
            {children}
          </main>
        </div>
      </div>

      <nav
        aria-label="Operations"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <div className="grid grid-cols-5">
          {operationsNavItems.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                <Icon className="size-5" aria-hidden />
                {item.shortLabel}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
