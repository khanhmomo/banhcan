'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

/**
 * Application-wide smart polling synchronization.
 *
 * A single global controller polls /api/revisions every 5 seconds while the
 * app is visible. The endpoint returns only tiny per-topic counters — one
 * indexed MongoDB read, sub-kilobyte response — so polling is cheap even
 * across several devices. When a topic relevant to the current page has
 * moved, the controller issues one batched router.refresh(): server
 * components silently re-fetch while every piece of client state — unsaved
 * form inputs, focus, scroll position, open dialogs, selected dates and
 * filters — is preserved, making updates completely invisible.
 *
 * Behavior guarantees:
 * - No overlapping requests (in-flight guard) and one timer per instance.
 * - Polling pauses while backgrounded/hidden; an immediate sync runs on
 *   foreground, window focus, and network recovery.
 * - Exponential backoff (5s → 60s cap) during network failures.
 * - The first response only establishes the baseline — the initial page
 *   load is already fresh, so no redundant refresh ever fires.
 */

export type SyncStatus = 'connected' | 'connecting' | 'offline';

const SyncStatusContext = createContext<SyncStatus>('connecting');

export function useSyncStatus() {
  return useContext(SyncStatusContext);
}

const STATUS_LABEL: Record<SyncStatus, string> = {
  connected: 'Đã kết nối',
  connecting: 'Đang kết nối lại',
  offline: 'Mất kết nối',
};

/** Subtle synchronization dot for the global shell header. */
export function SyncStatusDot() {
  const status = useSyncStatus();
  return (
    <span
      role="status"
      aria-label={STATUS_LABEL[status]}
      title={STATUS_LABEL[status]}
      className="flex items-center px-1"
    >
      <span
        className={
          status === 'connected'
            ? 'size-1.5 rounded-full bg-success'
            : status === 'connecting'
              ? 'size-1.5 animate-pulse rounded-full bg-warning'
              : 'size-1.5 rounded-full bg-destructive'
        }
        aria-hidden
      />
      <span className="sr-only">{STATUS_LABEL[status]}</span>
    </span>
  );
}

const POLL_MS = 5000;
const BACKOFF_CAP_MS = 60000;

function relevantTopics(pathname: string): Set<string> {
  if (pathname.startsWith('/kitchen')) return new Set(['kitchen', 'orders']);
  if (pathname.startsWith('/delivery') || pathname.startsWith('/receivables'))
    return new Set(['trips', 'orders', 'payments', 'kitchen']);
  if (pathname.startsWith('/reports')) return new Set(['payments', 'orders']);
  if (pathname.startsWith('/customers')) return new Set(['customers', 'orders']);
  if (pathname.startsWith('/settings')) return new Set(['settings', 'locations']);
  if (pathname.startsWith('/locations')) return new Set(['locations']);
  if (pathname.startsWith('/orders'))
    return new Set(['orders', 'payments', 'kitchen', 'customers', 'trips']);
  // Aggregate pages stay fully synchronized.
  return new Set(['orders', 'customers', 'kitchen', 'trips', 'payments', 'settings', 'locations']);
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<SyncStatus>('connecting');
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let backoffMs = POLL_MS;
    let baseline: Record<string, number> | null = null;
    let pendingRefresh: ReturnType<typeof setTimeout> | null = null;
    let hadFailure = false;

    function scheduleRefresh() {
      // Batch simultaneous topic movements into a single revalidation.
      if (pendingRefresh) return;
      pendingRefresh = setTimeout(() => {
        pendingRefresh = null;
        router.refresh();
      }, 300);
    }

    function schedule(delayMs: number) {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(tick, delayMs);
    }

    async function tick() {
      if (stopped) return;
      if (document.visibilityState === 'hidden') {
        // Paused while backgrounded — the visibility listener resumes with
        // an immediate catch-up poll on foreground.
        schedule(POLL_MS);
        return;
      }
      if (inFlight) return;
      inFlight = true;
      try {
        const response = await fetch('/api/revisions', { cache: 'no-store' });
        if (!response.ok) throw new Error(`revisions ${response.status}`);
        const revisions = (await response.json()) as Record<string, number>;
        if (baseline === null) {
          // First successful poll: establish the baseline only — the
          // server-rendered page is already current.
          baseline = revisions;
        } else {
          const relevant = relevantTopics(pathnameRef.current);
          let changed = false;
          for (const topic of Object.keys(revisions)) {
            if ((revisions[topic] ?? 0) !== (baseline[topic] ?? 0)) {
              if (relevant.has(topic)) changed = true;
            }
          }
          baseline = revisions;
          if (changed) scheduleRefresh();
        }
        backoffMs = POLL_MS;
        hadFailure = false;
        setStatus('connected');
      } catch {
        // Backoff during network failure — never overlap, never hammer.
        if (!hadFailure) setStatus('offline');
        hadFailure = true;
        backoffMs = Math.min(backoffMs * 2, BACKOFF_CAP_MS);
        if (!stopped) setStatus('connecting');
      } finally {
        inFlight = false;
        if (!stopped) schedule(hadFailure ? backoffMs : POLL_MS);
      }
    }

    function resync() {
      if (stopped || document.visibilityState !== 'visible') return;
      // Immediate catch-up on foreground/focus/reconnect — resets backoff
      // and skips the wait for the next scheduled tick.
      backoffMs = POLL_MS;
      if (timer) clearTimeout(timer);
      void tick();
    }

    document.addEventListener('visibilitychange', resync);
    window.addEventListener('focus', resync);
    window.addEventListener('online', resync);
    void tick();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (pendingRefresh) clearTimeout(pendingRefresh);
      document.removeEventListener('visibilitychange', resync);
      window.removeEventListener('focus', resync);
      window.removeEventListener('online', resync);
    };
    // One controller per application instance — pathname relevance is
    // evaluated per-poll via ref, so navigation never creates new timers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <SyncStatusContext.Provider value={status}>{children}</SyncStatusContext.Provider>;
}
