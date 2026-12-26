'use client';

import { useState } from 'react';
import { Maximize, Minimize } from 'lucide-react';

import { vi } from '@/lib/vi';

/** Fullscreen toggle for shared displays (kitchen screen). */
export function FullscreenToggle() {
  const [fullscreen, setFullscreen] = useState(false);

  async function toggle() {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => {});
      setFullscreen(true);
    } else {
      await document.exitFullscreen().catch(() => {});
      setFullscreen(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      aria-label={fullscreen ? vi.common.exitFullscreen : vi.common.fullscreen}
      title={fullscreen ? vi.common.exitFullscreen : vi.common.fullscreen}
      className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {fullscreen ? (
        <Minimize className="size-4" aria-hidden />
      ) : (
        <Maximize className="size-4" aria-hidden />
      )}
    </button>
  );
}
