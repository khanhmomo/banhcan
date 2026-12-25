'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { CircleCheck, Clock3, DatabaseZap, ShieldCheck, TriangleAlert } from 'lucide-react';

import { operationsNavItems } from '@/config/navigation';
import { businessDate } from '@/domain/operations';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export type ShellIntegrationStatus = {
  database: boolean;
  auth: boolean;
  mapsServer: boolean;
  mapsBrowser: boolean;
  timeZone: string;
};

const DATE_STORAGE_KEY = 'banh-can-ops.business-date';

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

function BusinessDateControl() {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(DATE_STORAGE_KEY);
    if (inputRef.current) {
      inputRef.current.value = stored ?? businessDate(new Date().toISOString());
    }
  }, []);

  function updateDate(nextDate: string) {
    if (inputRef.current) inputRef.current.value = nextDate;
    if (nextDate) window.localStorage.setItem(DATE_STORAGE_KEY, nextDate);
  }

  return (
    <div className="flex items-end gap-2">
      <label className="grid flex-1 gap-1 text-xs font-bold text-muted-foreground">
        Business date
        <Input
          ref={inputRef}
          type="date"
          aria-label="Business date"
          defaultValue=""
          onChange={(event) => {
            if (event.target.value) {
              window.localStorage.setItem(DATE_STORAGE_KEY, event.target.value);
            }
          }}
          className="bg-background"
        />
      </label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-11 rounded-xl px-3"
        onClick={() => updateDate(businessDate(new Date().toISOString()))}
      >
        Today
      </Button>
    </div>
  );
}

function IntegrationStatusCard({ status }: { status: ShellIntegrationStatus }) {
  const rows = [
    { label: 'Database', configured: status.database, milestone: 'M1' },
    { label: 'Authentication', configured: status.auth, milestone: 'M1' },
    {
      label: 'Route provider',
      configured: status.mapsServer && status.mapsBrowser,
      milestone: 'M3',
    },
  ];

  return (
    <section className="rounded-2xl border border-warning/35 bg-warning/45 p-4 text-sm text-foreground">
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-hidden />
        <div>
          <h2 className="font-black">M0 foundation mode</h2>
          <p className="mt-1 leading-5 text-muted-foreground">
            Synthetic fixture display only. Customer data, persistence, authentication and routing
            are not active.
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-2">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-2 text-xs font-bold"
          >
            <span className="flex items-center gap-1.5">
              {row.configured ? (
                <CircleCheck className="size-3.5 text-success-foreground" aria-hidden />
              ) : (
                <Clock3 className="size-3.5 text-muted-foreground" aria-hidden />
              )}
              {row.label}
            </span>
            <span className="text-muted-foreground">
              {row.configured ? 'Configured' : row.milestone}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function NavigationLinks({ pathname, compact = false }: { pathname: string; compact?: boolean }) {
  return (
    <>
      {operationsNavItems.map((item) => {
        const Icon = item.icon;
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group flex items-center gap-3 rounded-2xl px-3 font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              compact
                ? 'min-h-14 flex-col justify-center gap-1 px-1 text-[11px]'
                : 'min-h-12 text-sm',
              active
                ? compact
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-primary text-primary-foreground shadow-sm'
                : compact
                  ? 'text-muted-foreground hover:bg-accent hover:text-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <Icon className={cn('shrink-0', compact ? 'size-5' : 'size-4')} aria-hidden />
            <span>{compact ? item.shortLabel : item.label}</span>
            {!compact && active ? <span className="sr-only">current page</span> : null}
          </Link>
        );
      })}
    </>
  );
}

export function AppShell({
  children,
  integrationStatus,
}: {
  children: React.ReactNode;
  integrationStatus: ShellIntegrationStatus;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-76 flex-col border-r border-border bg-sidebar lg:flex">
        <div className="flex min-h-20 items-center border-b border-border px-5">
          <Brand />
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-5">
          <BusinessDateControl />
          <nav aria-label="Operations" className="mt-5 grid gap-1.5">
            <NavigationLinks pathname={pathname} />
          </nav>
        </div>
        <div className="border-t border-border p-4">
          <IntegrationStatusCard status={integrationStatus} />
          <p className="mt-3 flex items-center gap-1.5 text-xs leading-5 text-muted-foreground">
            <ShieldCheck className="size-3.5" aria-hidden />
            Server RBAC begins in M1. No production access is implied.
          </p>
        </div>
      </aside>

      <div className="min-h-dvh lg:pl-76">
        <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur lg:hidden">
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 py-2">
            <Brand />
            <Badge variant="warning" className="shrink-0">
              M0 demo
            </Badge>
          </div>
          <div className="border-t border-border/70 px-4 py-3">
            <BusinessDateControl />
          </div>
        </header>

        <div className="hidden border-b border-border bg-card/70 lg:block">
          <div className="mx-auto flex min-h-14 max-w-7xl items-center justify-between px-8">
            <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <DatabaseZap className="size-4" aria-hidden />
              Foundation shell · backend integration pending
            </div>
            <Badge variant="warning">No real customer data</Badge>
          </div>
        </div>

        <main className="mx-auto w-full max-w-7xl px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pt-8 lg:pb-10">
          {children}
        </main>
      </div>

      <nav
        aria-label="Operations navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 gap-1 border-t border-border bg-card/98 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(24,38,31,0.08)] lg:hidden"
      >
        <NavigationLinks pathname={pathname} compact />
      </nav>
    </div>
  );
}
