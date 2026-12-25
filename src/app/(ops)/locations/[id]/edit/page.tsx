import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PageHeader } from '@/components/operations/page-header';
import { LocationForm } from '@/components/operations/forms/location-form';
import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { getServerEnv } from '@/lib/env';
import { locationDto } from '@/server/dto';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { getLocation } from '@/server/services/locations';
import { ServiceError } from '@/server/services/errors';

export const metadata: Metadata = { title: vi.locationsPage.formTitleEdit };
export const dynamic = 'force-dynamic';

export default async function EditLocationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  if (!getServerEnv().MONGODB_URI) return <ConfigurationNotice />;
  let location;
  try {
    location = await getLocation(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return (
    <div>
      <PageHeader title={`${vi.locationsPage.editTitle}${location.displayName}`} />
      <LocationForm mode="edit" location={locationDto(location)} />
    </div>
  );
}
