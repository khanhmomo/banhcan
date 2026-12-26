'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, Share } from 'lucide-react';

import { vi } from '@/lib/vi';
import { Button } from '@/components/ui/button';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

function isStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

function isIos() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function InstallPanel() {
  // Hydration-safe mount detection: server and first client render agree on
  // the non-standalone shell; real values resolve before interaction.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const standalone = mounted && isStandalone();
  const ios = mounted && isIos();
  // Lazy initializer is safe: every branch is gated behind `mounted`, so the
  // first client render matches the server HTML regardless of this value.
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window === 'undefined' ? null : (window.__deferredInstallPrompt ?? null),
  );
  const [justInstalled, setJustInstalled] = useState(false);

  useEffect(() => {
    const listener = (event: Event) => {
      event.preventDefault();
      window.__deferredInstallPrompt = event as BeforeInstallPromptEvent;
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', listener);
    const installedListener = () => setJustInstalled(true);
    window.addEventListener('appinstalled', installedListener);
    return () => {
      window.removeEventListener('beforeinstallprompt', listener);
      window.removeEventListener('appinstalled', installedListener);
    };
  }, []);

  async function install() {
    if (!promptEvent) return;
    await promptEvent.prompt().catch(() => undefined);
    const choice = await promptEvent.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') {
      setJustInstalled(true);
      setPromptEvent(null);
      window.__deferredInstallPrompt = null;
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
        {vi.pwa.installTitle}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 px-4 py-3">
        <p className="text-sm text-muted-foreground">{vi.pwa.installSubtitle}</p>
        {standalone || justInstalled ? (
          <p className="flex items-center gap-1.5 text-sm font-medium text-success">
            <Check className="size-4" aria-hidden />
            {vi.pwa.installed}
          </p>
        ) : ios ? (
          <ol className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm text-foreground">
            {vi.pwa.iosSteps.map((step, index) => (
              <li key={step} className="flex items-start gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold">
                  {index + 1}
                </span>
                <span className="pt-0.5">
                  {step}
                  {index === 1 ? (
                    <Share className="ml-1 inline size-3.5 align-[-2px]" aria-hidden />
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        ) : promptEvent ? (
          <div>
            <Button type="button" className="h-10" onClick={() => void install()}>
              {vi.pwa.installAction}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{vi.pwa.androidHint}</p>
        )}
      </div>
    </section>
  );
}
