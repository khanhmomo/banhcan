import type { Role } from '@/server/db/types';

declare module 'next-auth' {
  interface User {
    roles?: Role[];
  }

  interface Session {
    user: {
      id: string;
      roles: Role[];
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    appUserId?: string;
    roles?: Role[];
  }
}
