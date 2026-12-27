import { NextResponse } from 'next/server';

import { getSession } from '@/server/session';
import { readRevisions } from '@/server/realtime';

export const dynamic = 'force-dynamic';

/**
 * Lightweight change-detection endpoint for smart polling. Returns only the
 * small revision counters — never collection data — so each poll is a single
 * indexed document read and a sub-kilobyte response. Authenticated; read-only.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
  }
  const revisions = await readRevisions();
  return NextResponse.json(revisions, {
    headers: { 'cache-control': 'no-store, max-age=0' },
  });
}
