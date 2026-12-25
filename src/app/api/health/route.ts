import { NextResponse } from 'next/server';

import { getIntegrationStatus } from '@/lib/env';

export function GET() {
  const integrations = getIntegrationStatus();
  return NextResponse.json({
    ok: true,
    service: 'banh-can-ops',
    timeZone: integrations.timeZone,
    integrations: {
      database: integrations.database,
      auth: integrations.auth,
      mapsServer: integrations.mapsServer,
      mapsBrowser: integrations.mapsBrowser,
    },
  });
}
