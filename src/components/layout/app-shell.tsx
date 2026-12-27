'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Lock, Settings, TriangleAlert } from 'lucide-react';

import { operationsNavItems } from '@/config/navigation';
import { vi } from '@/lib/vi';
import { cn } from '@/lib/utils';
import { lockDevice } from '@/server/auth-actions';
import { SyncStatusDot } from '@/components/realtime/realtime-provider';

export type ShellIntegrationStatus = {
  database: boolean;
  auth: boolean;
  mapsServer: boolean;
  mapsBrowser: boolean;
  timeZone: string;
};

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/orders"
      className="flex items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/logo-96.png" alt="" className="size-6 shrink-0 rounded-full" />
      <span
        className={cn(
          'truncate font-semibold tracking-tight text-foreground',
          compact ? 'text-[15px]' : 'text-base',
        )}
      >
        {vi.common.appName}
      </span>
    </Link>
  );
}

function ConfigurationWarning({ status }: { status: ShellIntegrationStatus }) {
  if (status.database && status.auth) return null;
  return (
    <div className="mx-4 mb-3 flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs leading-5 text-foreground">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
      <span>
        {!status.database ? 'Chưa cấu hình cơ sở dữ liệu. ' : ''}
        {!status.auth ? 'Chưa cấu hình mật mã truy cập. ' : ''}
        Chưa thể sử dụng cho đến khi hoàn tất cài đặt.
      </span>
    </div>
  );
}

function LockButton({ full = false }: { full?: boolean }) {
  return (
    <form action={lockDevice}>
      <button
        type="submit"
        className={cn(
          'flex items-center justify-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
          full ? 'h-9 w-full border border-border' : 'size-9',
        )}
        aria-label={vi.common.lockDevice}
      >
        <Lock className="size-3.5" aria-hidden />
        {full ? vi.common.lockDevice : null}
      </button>
    </form>
  );
}

function SettingsLink() {
  return (
    <Link
      href="/settings"
      aria-label={vi.pwa.settingsTitle}
      className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Settings className="size-3.5" aria-hidden />
    </Link>
  );
}

export function AppShell({
  children,
  deviceLabel,
  integrationStatus,
}: {
  children: React.ReactNode;
  deviceLabel: string;
  integrationStatus: ShellIntegrationStatus;
}) {
  const pathname = usePathname();
  const orderEntryMode = /^\/orders\/(new|[a-f\d]{24}\/edit)/.test(pathname);
  // Driver Mode is a dedicated fullscreen experience: the normal mobile
  // header and bottom navigation are hidden while a trip is being driven.
  const driverMode = pathname.startsWith('/delivery/trip');

  const scrollRef = useRef<HTMLElement>(null);
  // The content region — not the window — is the scroller in this shell, and
  // React preserves it across client-side navigations, so Next.js cannot
  // restore scroll itself. Reset to top on navigation — but not on initial
  // mount, where the scroll position is already correct and a late effect
  // would yank the user back to the top.
  const previousPath = useRef<string | null>(null);
  useEffect(() => {
    if (previousPath.current !== null && previousPath.current !== pathname) {
      scrollRef.current?.scrollTo({ top: 0 });
    }
    previousPath.current = pathname;
  }, [pathname]);

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-3 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        {vi.common.skipToContent}
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden h-full w-56 shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="border-b border-sidebar-border px-4 py-3.5">
          <Wordmark />
        </div>
        <nav aria-label={vi.common.operations} className="flex-1 px-2 py-2">
          {operationsNavItems.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-accent font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground active:bg-accent',
                )}
              >
                <Icon className="size-4 shrink-0" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
                <span>{item.label}</span>
                {active ? (
                  <span aria-hidden className="ml-auto size-1.5 rounded-full bg-primary" />
                ) : null}
              </Link>
            );
          })}
        </nav>
        <div className="px-3">
          <ConfigurationWarning status={integrationStatus} />
        </div>
        <div className="border-t border-sidebar-border px-3 py-3">
          <p className="mb-2 truncate px-1 text-xs text-muted-foreground" title={deviceLabel}>
            {deviceLabel}
          </p>
          <div className="flex items-center gap-1">
            <div className="flex-1">
              <LockButton full />
            </div>
            <SyncStatusDot />
            <SettingsLink />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile/tablet top bar — in-flow, always anchored to the top of the
            constrained viewport layout. Hidden in Driver Mode. */}
        {!driverMode ? (
          <header className="shrink-0 border-b border-border bg-card lg:hidden">
            <div className="flex h-12 items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
              <Wordmark compact />
              <div className="flex items-center gap-1">
                <SyncStatusDot />
                <SettingsLink />
                <LockButton />
              </div>
            </div>
          </header>
        ) : null}
        {!driverMode ? (
          <div className="shrink-0 lg:hidden">
            <ConfigurationWarning status={integrationStatus} />
          </div>
        ) : null}

        {/* Dedicated vertically scrollable content region. The shell itself
            never scrolls: header and bottom navigation are layout siblings,
            so they remain anchored regardless of scroll position, browser
            chrome, or keyboard resizing. */}
        <main
          id="main-content"
          ref={scrollRef}
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col',
            driverMode ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain',
          )}
        >
          {driverMode ? (
            children
          ) : (
            <div
              className={cn(
                'mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-6 sm:px-5 lg:px-6 lg:pt-5 lg:pb-8',
              )}
            >
              {children}
            </div>
          )}
        </main>

        {/* Mobile bottom navigation — in-flow at the bottom of the
            constrained viewport-height column. Cannot float mid-screen,
            cannot be scrolled away, and never overlaps content. */}
        {!driverMode && !orderEntryMode ? (
          <nav
            aria-label={vi.common.operations}
            className="shrink-0 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
          >
            <div className="flex h-14">
              {operationsNavItems.map((item) => {
                const active = isActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                  >
                    <Icon className="size-5" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
                    {item.shortLabel}
                  </Link>
                );
              })}
            </div>
          </nav>
        ) : null}
      </div>
    </div>
  );
}
