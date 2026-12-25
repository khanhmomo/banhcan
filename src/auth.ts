import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';

import { getServerEnv } from '@/lib/env';
import { normalizeEmail, rolesForEmail } from '@/server/auth/access';
import { findUserByEmail, upsertAllowlistedUser } from '@/server/db/users';
import type { Role } from '@/server/db/types';

const env = getServerEnv();
const googleConfigured = Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET);

// Test-only credentials sign-in for local/E2E verification. It is never registered in
// production builds and requires an explicit AUTH_TEST_MODE="email:password" opt-in.
const testModeConfigured =
  process.env.NODE_ENV !== 'production' && Boolean(env.AUTH_TEST_MODE?.includes(':'));
const testCredentials = testModeConfigured ? env.AUTH_TEST_MODE!.split(':') : [];
const testEmail = testModeConfigured ? normalizeEmail(testCredentials[0] ?? '') : undefined;
const testPassword = testModeConfigured ? testCredentials.slice(1).join(':') : undefined;

export function isTestModeEmail(email: string | null | undefined) {
  return Boolean(testEmail && email && normalizeEmail(email) === testEmail);
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    ...(googleConfigured
      ? [
          Google({
            clientId: env.AUTH_GOOGLE_ID,
            clientSecret: env.AUTH_GOOGLE_SECRET,
          }),
        ]
      : []),
    ...(testModeConfigured
      ? [
          Credentials({
            name: 'Test sign-in (non-production only)',
            credentials: {
              email: { label: 'Email', type: 'email' },
              password: { label: 'Password', type: 'password' },
            },
            authorize(credentials) {
              if (
                typeof credentials?.email === 'string' &&
                typeof credentials?.password === 'string' &&
                normalizeEmail(credentials.email) === testEmail &&
                credentials.password === testPassword
              ) {
                return { email: testEmail, name: 'Test Operator' };
              }
              return null;
            },
          }),
        ]
      : []),
  ],
  session: { strategy: 'jwt' },
  pages: { signIn: '/sign-in' },
  callbacks: {
    async signIn({ user }) {
      if (!user.email) return false;
      const testUser = isTestModeEmail(user.email);
      const roles: Role[] | undefined = testUser
        ? ['owner', 'operator', 'driver']
        : rolesForEmail(user.email, env.ALLOWLISTED_EMAILS, env.AUTH_USER_ROLES);
      if (!roles) return false;
      try {
        await upsertAllowlistedUser({
          email: user.email,
          displayName: user.name ?? user.email,
          roles,
        });
        return true;
      } catch {
        return false;
      }
    },
    async jwt({ token, user }) {
      if (user?.email) {
        const databaseUser = await findUserByEmail(user.email);
        token.appUserId = databaseUser?._id.toString();
        token.roles = databaseUser?.roles ?? [];
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = typeof token.appUserId === 'string' ? token.appUserId : '';
        session.user.roles = Array.isArray(token.roles) ? (token.roles as Role[]) : [];
      }
      return session;
    },
  },
});
