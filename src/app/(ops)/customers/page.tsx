import type { Metadata } from 'next';
import Link from 'next/link';
import { Plus, Search } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { PageHeader } from '@/components/operations/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getServerEnv } from '@/lib/env';
import { formatPhone } from '@/lib/labels';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { listCustomers } from '@/server/services/customers';

export const metadata: Metadata = { title: vi.customers.title };
export const dynamic = 'force-dynamic';

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireSession();
  const params = await searchParams;
  const query = params.q ?? '';
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader title={vi.customers.title} />
        <ConfigurationNotice />
      </div>
    );
  }
  const customers = await listCustomers(query);

  return (
    <div>
      <PageHeader
        title={vi.customers.title}
        actions={
          <Button asChild size="sm" className="h-9">
            <Link href="/customers/new">
              <Plus aria-hidden />
              {vi.customers.newCustomer}
            </Link>
          </Button>
        }
      />
      <form action="/customers" className="relative mb-4 max-w-sm">
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          name="q"
          defaultValue={query}
          placeholder={vi.customers.searchPlaceholder}
          aria-label={vi.common.search}
          className="h-9 pl-8"
        />
      </form>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {customers.map((customer) => (
          <Link
            key={customer._id.toString()}
            href={`/customers/${customer._id.toString()}`}
            className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 outline-none last:border-0 hover:bg-accent/50 focus-visible:bg-accent"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{customer.displayName}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {formatPhone(customer.phoneE164)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              {customer.savedAddresses[0] ? (
                <p className="max-w-44 truncate text-xs text-muted-foreground sm:max-w-64">
                  {customer.savedAddresses[0].line1}, {customer.savedAddresses[0].city}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">{vi.customers.noSavedAddress}</p>
              )}
            </div>
          </Link>
        ))}
        {!customers.length ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {query ? vi.customers.emptySearch : vi.customers.empty}
          </p>
        ) : null}
      </div>
    </div>
  );
}
