import type { Metadata } from 'next';
import Link from 'next/link';
import { Plus, Search } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { CustomerList } from '@/components/operations/customer-list';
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

      <CustomerList
        rows={customers.map((customer) => ({
          id: customer._id.toString(),
          displayName: customer.displayName,
          phone: formatPhone(customer.phoneE164),
          firstAddress: customer.savedAddresses[0]
            ? `${customer.savedAddresses[0].line1}, ${customer.savedAddresses[0].city}`
            : undefined,
        }))}
        emptyMessage={query ? vi.customers.emptySearch : vi.customers.empty}
      />
    </div>
  );
}
