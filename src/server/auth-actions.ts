'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { getServerEnv } from '@/lib/env';
import { translateError } from '@/lib/error-vi';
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
      error: 'Chưa cấu hình truy cập. Chủ nhà cần thiết lập biến môi trường.',
    };
  }
  const key = await clientKey();
  try {
    await assertNotRateLimited(key);
  } catch (error) {
    return {
      ok: false,
      error: translateError(
        error instanceof Error
          ? error.message
          : 'Too many incorrect attempts. Try again in 15 minutes.',
      ),
    };
  }

  if (!passcodeMatches(passcode, env.ACCESS_PASSCODE)) {
    await recordFailedAttempt(key);
    return { ok: false, error: 'Sai mật mã. Vui lòng thử lại.' };
  }
  await resetAttempts(key);
  await establishSession(deviceLabel);
  return { ok: true };
}

export async function lockDevice() {
  await clearSession();
  redirect('/sign-in');
}
