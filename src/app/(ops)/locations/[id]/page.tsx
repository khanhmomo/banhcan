import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalLink, Pencil } from 'lucide-react';

import { PageHeader } from '@/components/operations/page-header';
import { Button } from '@/components/ui/button';
import { getServerEnv } from '@/lib/env';
import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { formatDateTime } from '@/lib/labels';
import { requireSession } from '@/server/session';
import { getLocation } from '@/server/services/locations';
import { ServiceError } from '@/server/services/errors';

export const metadata: Metadata = { title: 'Location' };
export const dynamic = 'force-dynamic';

export default async function LocationPage({ params }: { params: Promise<{ id: string }> }) {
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

  const rows: Array<[string, string | undefined]> = [
    ['Address text', location.originalText],
    ['Formatted address', location.formattedAddress],
    ['Aliases', location.aliases.length ? location.aliases.join(', ') : undefined],
    ['Place ID', location.placeId],
    [
      'Coordinates',
      location.lat !== undefined && location.lng !== undefined
        ? `${location.lat}, ${location.lng}`
        : undefined,
    ],
    ['Delivery instructions', location.deliveryInstructions],
  ];

  return (
    <div>
      <PageHeader
        title={location.displayName}
        actions={
          <Button asChild variant="outline" size="sm" className="h-8">
            <Link href={`/locations/${location._id.toString()}/edit`}>
              <Pencil className="size-3.5" aria-hidden />
              Edit
            </Link>
          </Button>
        }
      />
      <div className="max-w-xl rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <span
            className={
              location.verification !== 'unverified'
                ? 'text-xs font-medium text-success'
                : 'text-xs font-medium text-amber-700'
            }
          >
            {location.verification === 'verified'
              ? 'Verified — routing-ready'
              : location.verification === 'manual'
                ? 'Manually confirmed — usable for delivery'
                : 'Unverified — not routing-ready'}
            {location.archivedAt ? ' · archived' : ''}
          </span>
        </div>
        <dl className="grid gap-2.5 px-4 py-3 text-sm">
          {rows.map(([label, value]) =>
            value ? (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 break-words">{value}</dd>
              </div>
            ) : null,
          )}
          {location.googleMapsUrl ? (
            <div>
              <dt className="text-xs text-muted-foreground">Google Maps</dt>
              <dd className="mt-0.5">
                <a
                  href={location.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 break-all text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ExternalLink className="size-3 shrink-0" aria-hidden />
                  Open in Google Maps
                </a>
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Created {formatDateTime(location.createdAt.toISOString())} · updated{' '}
          {formatDateTime(location.updatedAt.toISOString())}
        </p>
      </div>
    </div>
  );
}
