import type { Role } from '@/server/db/types';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseAllowlistedEmails(value: string | undefined): Set<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((email) => normalizeEmail(email))
      .filter(Boolean),
  );
}

export function parseUserRoleMap(value: string | undefined): Map<string, Role[]> {
  const entries = new Map<string, Role[]>();
  for (const rawEntry of (value ?? '').split(',')) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    const [email, roleList] = entry.split(':');
    if (!email || !roleList) continue;
    entries.set(normalizeEmail(email), [
      ...new Set(
        roleList
          .split('+')
          .filter(
            (role): role is Role => role === 'owner' || role === 'operator' || role === 'driver',
          ),
      ),
    ]);
  }
  return entries;
}

export function rolesForEmail(
  email: string,
  allowlist: string | undefined,
  roleMapValue: string | undefined,
): Role[] | undefined {
  const normalized = normalizeEmail(email);
  if (!parseAllowlistedEmails(allowlist).has(normalized)) return undefined;
  const roles = parseUserRoleMap(roleMapValue).get(normalized);
  return roles?.length ? roles : undefined;
}

export function hasAnyRole(userRoles: Role[] | undefined, required: readonly Role[]): boolean {
  return Boolean(userRoles?.some((role) => required.includes(role)));
}
