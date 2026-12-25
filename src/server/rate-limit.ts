import 'server-only';

import { createHmac } from 'node:crypto';

import { getDb } from '@/server/db/mongo';

type RateLimitDoc = { _id: string; count: number; windowStart: Date };

function rateLimits(db: Awaited<ReturnType<typeof getDb>>) {
  return db.collection<RateLimitDoc>('rateLimits');
}
import { getServerEnv } from '@/lib/env';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

// Per-instance fallback used only when MongoDB is briefly unreachable.
const memoryAttempts = new Map<string, { count: number; windowStart: number }>();

export function hashRateLimitKey(identifier: string) {
  const secret = getServerEnv().SESSION_SECRET ?? 'rate-limit-key';
  return createHmac('sha256', secret).update(identifier).digest('base64url');
}

function memoryRecord(key: string) {
  const now = Date.now();
  const existing = memoryAttempts.get(key);
  if (!existing || now - existing.windowStart > WINDOW_MS) {
    memoryAttempts.set(key, { count: 1, windowStart: now });
    return { count: 1, windowStart: now };
  }
  existing.count += 1;
  return existing;
}

function memoryCount(key: string) {
  const existing = memoryAttempts.get(key);
  if (!existing || Date.now() - existing.windowStart > WINDOW_MS) return 0;
  return existing.count;
}

/** Throws when too many failed attempts occurred inside the current window. */
export async function assertNotRateLimited(key: string) {
  let count = memoryCount(key);
  try {
    const db = await getDb();
    const doc = await rateLimits(db).findOne({ _id: key });
    if (doc && Date.now() - new Date(doc.windowStart).getTime() <= WINDOW_MS) {
      count = Math.max(count, doc.count ?? 0);
    }
  } catch {
    // Mongo unreachable: fall back to per-instance limiting only.
  }
  if (count >= MAX_FAILURES) {
    throw new Error('Too many incorrect attempts. Try again in 15 minutes.');
  }
}

export async function recordFailedAttempt(key: string) {
  memoryRecord(key);
  try {
    const db = await getDb();
    const existing = await rateLimits(db).findOne({ _id: key });
    const now = new Date();
    if (!existing || now.getTime() - new Date(existing.windowStart).getTime() > WINDOW_MS) {
      await rateLimits(db).updateOne(
        { _id: key },
        { $set: { count: 1, windowStart: now } },
        { upsert: true },
      );
    } else {
      await rateLimits(db).updateOne({ _id: key }, { $inc: { count: 1 } });
    }
  } catch {
    // Per-instance limiting still applies.
  }
}

export async function resetAttempts(key: string) {
  memoryAttempts.delete(key);
  try {
    const db = await getDb();
    await rateLimits(db).deleteOne({ _id: key });
  } catch {
    // Nothing further to clear.
  }
}
