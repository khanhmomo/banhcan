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
 * Application-wide realtime synchronization.
 *
 * Architecture: devices subscribe to a single Ably channel with subscribe-only
 * tokens issued by /api/realtime-auth. Server actions publish minimal topic
 * events after successful database mutations — events never carry customer or
 * financial payloads, they are pure revalidation signals. On receipt the
 * client issues a targeted router.refresh(), which re-fetches server components
 * while preserving client state: scroll position, open dialogs, selected dates
 * and — critically — unsaved form inputs, because useState/useRef survive.
 *
 * Resilience: Ably auto-reconnects; any state transition back to 'connected'
 * triggers a resync to cover events missed while disconnected or backgrounded
 * (iOS PWAs suspend connections in background). visibilitychange/focus/online
 * resyncs double as the lightweight fallback when the realtime service is
 * unavailable or unconfigured — the app stays correct, just less instant.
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

type OpsEvent = { topic?: string };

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
  const pendingRefresh = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let closed = false;
    // Ably types are heavy for the dynamic-import boundary; the client is
    // created once per mount and fully closed on unmount.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let client: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let channel: any = null;

    function scheduleRefresh() {
      // Batch bursts of events into one refresh — e.g. a trip completion
      // publishes trips+payments; the page should revalidate once.
      if (pendingRefresh.current) return;
      pendingRefresh.current = setTimeout(() => {
        pendingRefresh.current = null;
        router.refresh();
      }, 450);
    }

    function onMessage(message: { data?: OpsEvent }) {
      const topic = message.data?.topic;
      if (!topic) return;
      // Only refresh when the changed data can appear on the current page.
      if (relevantTopics(pathnameRef.current).has(topic)) scheduleRefresh();
    }

    async function connect() {
      try {
        const authProbe = await fetch('/api/realtime-auth', { cache: 'no-store' });
        if (!authProbe.ok) {
          // Unauthenticated or realtime not configured — foreground resync
          // below still keeps devices eventually consistent.
          setStatus('offline');
          return;
        }
        const { default: Ably } = await import('ably');
        if (closed) return;
        client = new Ably.Realtime({ authUrl: '/api/realtime-auth', echoMessages: false });
        client.connection.on((stateChange: { current: string; previous: string }) => {
          if (stateChange.current === 'connected') {
            setStatus('connected');
            // Resync after any reconnect — covers events missed while
            // disconnected, backgrounded, or asleep.
            if (stateChange.previous !== 'initialized') router.refresh();
          } else if (
            stateChange.current === 'disconnected' ||
            stateChange.current === 'suspended' ||
            stateChange.current === 'failed'
          ) {
            setStatus('offline');
          } else {
            setStatus('connecting');
          }
        });
        channel = client.channels.get('ops');
        channel.subscribe('ops', onMessage);
      } catch {
        setStatus('offline');
      }
    }

    void connect();

    // Lifecycle resync — the fallback synchronization mechanism and the
    // foreground recovery path for suspended PWA connections.
    function resync() {
      if (document.visibilityState === 'visible') router.refresh();
    }
    document.addEventListener('visibilitychange', resync);
    window.addEventListener('focus', resync);
    window.addEventListener('online', resync);

    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', resync);
      window.removeEventListener('focus', resync);
      window.removeEventListener('online', resync);
      if (pendingRefresh.current) {
        clearTimeout(pendingRefresh.current);
        pendingRefresh.current = null;
      }
      try {
        if (channel) channel.unsubscribe('ops', onMessage);
        if (client) client.close();
      } catch {
        // best-effort cleanup
      }
    };
    // One subscription for the session lifetime — pathname relevance is
    // evaluated per-event via ref, so navigation never resubscribes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <SyncStatusContext.Provider value={status}>{children}</SyncStatusContext.Provider>;
}
