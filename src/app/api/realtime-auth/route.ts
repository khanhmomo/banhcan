import { NextResponse } from 'next/server';
import Ably from 'ably';

import { getSession } from '@/server/session';

export const dynamic = 'force-dynamic';

/**
 * Issues short-lived Ably token requests for authenticated devices only.
 * The API key never reaches the browser — clients receive a token request
 * they can exchange with Ably directly. Subscriptions are subscribe-only:
 * publishing happens exclusively server-side after database mutations.
 */
export async function GET() {
  const session = await getSession();
  const key = process.env.ABLY_API_KEY;
  if (!session || !key) {
    return NextResponse.json({ error: 'unavailable' }, { status: 401 });
  }
  const rest = new Ably.Rest({ key });
  const tokenRequest = await rest.auth.createTokenRequest({
    capability: JSON.stringify({ ops: ['subscribe'] }),
    ttl: 60 * 60 * 1000,
  });
  return NextResponse.json(tokenRequest);
}
