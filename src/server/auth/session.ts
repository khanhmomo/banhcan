import 'server-only';

import { redirect } from 'next/navigation';

import { auth } from '@/auth';
import { hasAnyRole } from '@/server/auth/access';
import type { Role } from '@/server/db/types';

export type Actor = {
  id: string;
  email: string;
  displayName: string;
  roles: Role[];
};

export async function getActor(): Promise<Actor | undefined> {
  const session = await auth();
  if (!session?.user?.id || !session.user.email || !session.user.roles.length) return undefined;
  return {
    id: session.user.id,
    email: session.user.email,
    displayName: session.user.name ?? session.user.email,
    roles: session.user.roles,
  };
}

export async function requireActor(
  requiredRoles: readonly Role[] = ['owner', 'operator', 'driver'],
): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect('/sign-in');
  if (!hasAnyRole(actor.roles, requiredRoles)) redirect('/unauthorized');
  return actor;
}

export function assertActorRole(actor: Actor, requiredRoles: readonly Role[]) {
  if (!hasAnyRole(actor.roles, requiredRoles)) {
    const error = new Error('You do not have permission to perform this action.');
    error.name = 'AuthorizationError';
    throw error;
  }
}
