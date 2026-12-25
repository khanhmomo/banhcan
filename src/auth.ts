import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';

import { getServerEnv } from '@/lib/env';
import { rolesForEmail } from '@/server/auth/access';
import { findUserByEmail, upsertAllowlistedUser } from '@/server/db/users';
import type { Role } from '@/server/db/types';

const env = getServerEnv();
const googleConfigured = Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET);

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: googleConfigured
    ? [
        Google({
          clientId: env.AUTH_GOOGLE_ID,
          clientSecret: env.AUTH_GOOGLE_SECRET,
        }),
      ]
    : [],
  session: { strategy: 'jwt' },
  pages: { signIn: '/sign-in' },
  callbacks: {
    async signIn({ user }) {
      if (!user.email) return false;
      const roles = rolesForEmail(user.email, env.ALLOWLISTED_EMAILS, env.AUTH_USER_ROLES);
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
