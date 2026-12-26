import type { Metadata } from 'next';
import Link from 'next/link';
import { Archive, BadgeCheck, Plus, Search } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { PageHeader } from '@/components/operations/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getServerEnv } from '@/lib/env';
import { vi } from '@/lib/vi';
import { displayLocationText } from '@/lib/location-display';
import { requireSession } from '@/server/session';
import { listLocations } from '@/server/services/locations';

export const metadata: Metadata = { title: vi.locationsPage.title };
export const dynamic = 'force-dynamic';

export default async function LocationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; archived?: string }>;
}) {
  await requireSession();
  const params = await searchParams;
  const query = params.q ?? '';
  const showArchived = params.archived === '1';
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader title={vi.locationsPage.title} />
        <ConfigurationNotice />
      </div>
    );
  }
  const locations = await listLocations(query, showArchived);

  return (
    <div>
      <PageHeader
        title={vi.locationsPage.title}
        actions={
          <Button asChild size="sm" className="h-9">
            <Link href="/locations/new">
              <Plus aria-hidden />
              {vi.locationsPage.newLocation}
            </Link>
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form action="/locations" className="relative w-full max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            name="q"
            defaultValue={query}
            placeholder={vi.locationsPage.searchPlaceholder}
            aria-label={vi.common.search}
            className="h-9 pl-8"
          />
          {showArchived ? <input type="hidden" name="archived" value="1" /> : null}
        </form>
        <Link
          href={showArchived ? '/locations' : '/locations?archived=1'}
          className="flex h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Archive className="size-3.5" aria-hidden />
          {showArchived ? vi.locationsPage.hideArchived : vi.locationsPage.showArchived}
        </Link>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {locations.length ? (
          locations.map((location) => (
            <Link
              key={location._id.toString()}
              href={`/locations/${location._id.toString()}`}
              className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 outline-none last:border-0 hover:bg-accent/50 focus-visible:bg-accent"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                  {location.verification !== 'unverified' ? (
                    <BadgeCheck className="size-3.5 shrink-0 text-success" aria-hidden />
                  ) : null}
                  {location.displayName}
                  {location.archivedAt ? (
                    <span className="text-xs font-normal text-muted-foreground">
                      ({vi.locationsPage.archived})
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {displayLocationText({
                    text: location.originalText,
                    formattedAddress: location.formattedAddress,
                    googleMapsUrl: location.googleMapsUrl,
                  })}
                  {location.aliases.length
                    ? ` · ${vi.locationsPage.alsoKnownAs} ${location.aliases.join(', ')}`
                    : ''}
                </p>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {location.verification === 'verified'
                  ? vi.locationsPage.verified
                  : location.verification === 'manual'
                    ? vi.locationsPage.confirmed
                    : vi.locationsPage.unverified}
              </span>
            </Link>
          ))
        ) : (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            {query ? vi.locationsPage.emptySearch : vi.locationsPage.empty}
          </p>
        )}
      </div>
    </div>
  );
}
