'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { getServerEnv } from '@/lib/env';
import { clearSession, establishSession, passcodeMatches } from '@/server/session';
import {
  assertNotRateLimited,
  hashRateLimitKey,
  recordFailedAttempt,
  resetAttempts,
} from '@/server/rate-limit';

export type UnlockResult = { ok: true } | { ok: false; error: string };

async function clientKey() {
  const headerStore = await headers();
  const forwarded = headerStore.get('x-forwarded-for')?.split(',')[0]?.trim();
  return hashRateLimitKey(forwarded || 'unknown-client');
}

export async function unlockWithPasscode(
  passcode: string,
  deviceLabel: string,
): Promise<UnlockResult> {
  const env = getServerEnv();
  if (!env.ACCESS_PASSCODE || !env.SESSION_SECRET) {
    return {
      ok: false,
      error: 'Access control is not configured. The owner must set environment variables.',
    };
  }
  const key = await clientKey();
  try {
    await assertNotRateLimited(key);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Too many attempts' };
  }

  if (!passcodeMatches(passcode, env.ACCESS_PASSCODE)) {
    await recordFailedAttempt(key);
    return { ok: false, error: 'Incorrect passcode' };
  }
  await resetAttempts(key);
  await establishSession(deviceLabel);
  return { ok: true };
}

export async function lockDevice() {
  await clearSession();
  redirect('/sign-in');
}
