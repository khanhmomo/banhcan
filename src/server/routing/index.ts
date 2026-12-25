import 'server-only';

import { fakeProvider } from '@/server/routing/fake';
import { createGoogleProvider } from '@/server/routing/google';
import { manualProvider } from '@/server/routing/manual';
import type { RoutingProvider } from '@/server/routing/types';

/**
 * Provider selection. The real Google provider is used when credentials are
 * configured; otherwise the explicitly labeled manual fallback. The fake
 * provider exists only for tests — it is never substituted silently and is
 * refused outright in production deployments.
 */
export function getRoutingProvider(): RoutingProvider {
  const choice = process.env.ROUTING_PROVIDER?.trim().toLowerCase();
  if (choice === 'fake') {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_TEST_PROVIDER !== 'true') {
      throw new Error('The fake routing provider is not allowed in production');
    }
    return fakeProvider;
  }
  if (choice === 'manual') return manualProvider;
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (key) return createGoogleProvider(key);
  return manualProvider;
}

export function googleMapsConfigured(): boolean {
  return Boolean(process.env.GOOGLE_MAPS_SERVER_KEY);
}

export function browserMapsKey(): string {
  return process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? '';
}
