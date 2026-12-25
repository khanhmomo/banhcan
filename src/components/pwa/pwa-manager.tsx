'use client';

import { useEffect, useState } from 'react';

import { vi } from '@/lib/vi';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

declare global {
  interface Window {
    __deferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

/**
 * Registers the service worker, captures the install prompt for the Settings
 * page, and surfaces a non-intrusive update notification. Never reloads
 * automatically — the user always chooses when to apply an update.
 */
export function PwaManager() {
  const [updateReady, setUpdateReady] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      window.__deferredInstallPrompt = event as BeforeInstallPromptEvent;
    });

    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;

    let registration: ServiceWorkerRegistration | null = null;
    let cancelled = false;

    async function register() {
      registration = await navigator.serviceWorker.register('/sw.js').catch(() => null);
      if (!registration || cancelled) return;
      if (registration.waiting) setUpdateReady(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration?.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            setUpdateReady(worker);
          }
        });
      });
    }
    void register();
    return () => {
      cancelled = true;
    };
  }, []);

  function applyUpdate() {
    if (!updateReady) return;
    // User-initiated reload only — never automatic, so unsaved order-form
    // state is never destroyed by the update lifecycle itself.
    updateReady.postMessage('SKIP_WAITING');
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    });
  }

  if (!updateReady) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 shadow-lg lg:bottom-5"
    >
      <span className="text-sm text-foreground">{vi.pwa.updateAvailable}</span>
      <button
        type="button"
        onClick={applyUpdate}
        className="h-8 shrink-0 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
      >
        {vi.pwa.updateAction}
      </button>
      <button
        type="button"
        onClick={() => setUpdateReady(null)}
        className="h-8 shrink-0 rounded-md px-2 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {vi.pwa.updateLater}
      </button>
    </div>
  );
}
