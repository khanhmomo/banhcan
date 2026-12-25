import type { Metadata } from 'next';

import { PageHeader } from '@/components/operations/page-header';
import { LocationForm } from '@/components/operations/forms/location-form';
import { requireSession } from '@/server/session';

export const metadata: Metadata = { title: 'New location' };
export const dynamic = 'force-dynamic';

export default async function NewLocationPage() {
  await requireSession();
  return (
    <div>
      <PageHeader title="New location" />
      <LocationForm mode="create" />
    </div>
  );
}
