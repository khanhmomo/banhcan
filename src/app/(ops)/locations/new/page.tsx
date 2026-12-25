import type { Metadata } from 'next';

import { PageHeader } from '@/components/operations/page-header';
import { LocationForm } from '@/components/operations/forms/location-form';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';

export const metadata: Metadata = { title: vi.locationsPage.formTitleNew };
export const dynamic = 'force-dynamic';

export default async function NewLocationPage() {
  await requireSession();
  return (
    <div>
      <PageHeader title={vi.locationsPage.formTitleNew} />
      <LocationForm mode="create" />
    </div>
  );
}
