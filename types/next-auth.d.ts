import type { DefaultSession } from 'next-auth';

import type { Role } from '@/server/db/types';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      roles: Role[];
    } & DefaultSession['user'];
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    appUserId?: string;
    roles?: Role[];
  }
}
