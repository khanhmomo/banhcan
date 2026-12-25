import type { Metadata } from 'next';

import { PageHeader } from '@/components/operations/page-header';
import { RoutePlanner } from '@/components/operations/route-planner';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';

export const metadata: Metadata = { title: vi.trips.previewTitle };
export const dynamic = 'force-dynamic';

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; ids?: string; test?: string }>;
}) {
  await requireSession();
  const params = await searchParams;
  return (
    <div>
      <PageHeader title={vi.trips.previewTitle} />
      <RoutePlanner
        businessDate={params.date ?? ''}
        orderIds={(params.ids ?? '').split(',').filter(Boolean)}
        isTest={params.test === '1'}
      />
    </div>
  );
}
