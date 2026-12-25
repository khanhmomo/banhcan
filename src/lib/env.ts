import 'server-only';

import { parseEnv } from './env-schema';

let cachedEnv: ReturnType<typeof parseEnv> | undefined;

export function getServerEnv() {
  cachedEnv ??= parseEnv(process.env);
  return cachedEnv;
}

export function getIntegrationStatus() {
  const env = getServerEnv();
  const authConfigured = Boolean(
    env.AUTH_SECRET && env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET && env.ALLOWLISTED_EMAILS,
  );

  return {
    database: Boolean(env.MONGODB_URI),
    auth: authConfigured,
    mapsServer: Boolean(env.GOOGLE_MAPS_SERVER_KEY),
    mapsBrowser: Boolean(env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY),
    timeZone: env.APP_TIME_ZONE,
  } as const;
}
