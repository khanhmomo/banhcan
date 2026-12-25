import 'server-only';

import type { Collection } from 'mongodb';

import { getDb } from '@/server/db/mongo';
import type { Role, UserDocument } from '@/server/db/types';
import { normalizeEmail } from '@/server/auth/access';

async function users(): Promise<Collection<UserDocument>> {
  return (await getDb()).collection<UserDocument>('users');
}

export async function upsertAllowlistedUser({
  email,
  displayName,
  roles,
}: {
  email: string;
  displayName: string;
  roles: Role[];
}) {
  const emailNormalized = normalizeEmail(email);
  const now = new Date();
  const result = await (
    await users()
  ).findOneAndUpdate(
    { emailNormalized },
    {
      $set: {
        displayName: displayName || emailNormalized,
        roles,
        active: true,
        updatedAt: now,
        lastSignInAt: now,
      },
      $setOnInsert: { emailNormalized, createdAt: now },
    },
    { upsert: true, returnDocument: 'after' },
  );
  return result;
}

export async function findUserByEmail(email: string) {
  return (await users()).findOne({ emailNormalized: normalizeEmail(email), active: true });
}
