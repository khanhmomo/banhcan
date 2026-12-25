'use client';

/**
 * Lightweight client-side registry of unsaved or in-progress work. Forms and
 * mutation surfaces register while they hold unsubmitted state or a pending
 * server action; the PWA update lifecycle consults this registry before
 * reloading so updates can never silently destroy work.
 */
const entries = new Map<string, string>();

export function registerUnsavedWork(id: string, label: string) {
  entries.set(id, label);
}

export function clearUnsavedWork(id: string) {
  entries.delete(id);
}

export function getUnsavedWork(): string[] {
  return [...entries.values()];
}

export function hasUnsavedWork(): boolean {
  return entries.size > 0;
}

import { useEffect } from 'react';

/**
 * Registers `label` under `id` while `active` is true. Use for any form or
 * mutation surface whose interruption could lose user work.
 */
export function useUnsavedWork(id: string, active: boolean, label: string) {
  useEffect(() => {
    if (!active) return;
    registerUnsavedWork(id, label);
    return () => clearUnsavedWork(id);
  }, [id, active, label]);
}
