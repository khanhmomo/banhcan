import { NextResponse } from 'next/server';

import { getSession } from '@/server/session';
import { searchLocations } from '@/server/services/locations';

export const dynamic = 'force-dynamic';

/** Lightweight autocomplete endpoint for the order-entry location input. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const query = new URL(request.url).searchParams.get('q') ?? '';
  const suggestions = await searchLocations(query.slice(0, 160));
  return NextResponse.json({ suggestions });
}
