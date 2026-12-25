import 'server-only';

import { parseEnv } from './env-schema';

let cachedEnv: ReturnType<typeof parseEnv> | undefined;

export function getServerEnv() {
  cachedEnv ??= parseEnv(process.env);
  return cachedEnv;
}

export function getIntegrationStatus() {
  const env = getServerEnv();
  const authConfigured = Boolean(env.SESSION_SECRET && env.ACCESS_PASSCODE);

  return {
    database: Boolean(env.MONGODB_URI),
    auth: authConfigured,
    mapsServer: Boolean(env.GOOGLE_MAPS_SERVER_KEY),
    mapsBrowser: Boolean(env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY),
    timeZone: env.APP_TIME_ZONE,
  } as const;
}
