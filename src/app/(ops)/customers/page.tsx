import type { Metadata } from 'next';
import Link from 'next/link';
import { Plus } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { PageHeader } from '@/components/operations/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getServerEnv } from '@/lib/env';
import { formatPhone } from '@/lib/labels';
import { requireActor } from '@/server/auth/session';
import { listCustomers } from '@/server/services/customers';

export const metadata: Metadata = { title: 'Customers' };
export const dynamic = 'force-dynamic';

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const actor = await requireActor(['owner', 'operator', 'driver']);
  const params = await searchParams;
  const query = params.q ?? '';
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader
          eyebrow="Customer management"
          title="Customers"
          description="Search customers and manage saved addresses."
        />
        <ConfigurationNotice />
      </div>
    );
  }
  const customers = await listCustomers(query);
  const canWrite = actor.roles.some((role) => role === 'owner' || role === 'operator');

  return (
    <div>
      <PageHeader
        eyebrow="Customer management"
        title="Customers"
        description="Search by name or phone. Editing a customer never changes past orders — every order keeps its own snapshot."
      />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <form action="/customers" className="flex flex-1 gap-2">
          <Input
            name="q"
            defaultValue={query}
            placeholder="Search name or phone"
            aria-label="Search customers"
            className="h-12 rounded-xl bg-card"
          />
          <Button type="submit" variant="outline" className="h-12 rounded-xl font-bold">
            Search
          </Button>
        </form>
        {canWrite ? (
          <Button asChild className="h-12 rounded-xl font-black">
            <Link href="/customers/new">
              <Plus className="size-4" aria-hidden />
              New customer
            </Link>
          </Button>
        ) : null}
      </div>

      <div className="grid gap-3">
        {customers.map((customer) => (
          <Link
            key={customer._id.toString()}
            href={`/customers/${customer._id.toString()}`}
            className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Card className="transition-colors hover:border-primary/40">
              <CardContent className="flex flex-wrap items-center gap-x-5 gap-y-1 p-4 sm:p-5">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate text-base font-black">{customer.displayName}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatPhone(customer.phoneE164)}
                  </p>
                </div>
                <p className="text-sm font-semibold text-muted-foreground">
                  {customer.savedAddresses.length} saved{' '}
                  {customer.savedAddresses.length === 1 ? 'address' : 'addresses'}
                </p>
              </CardContent>
            </Card>
          </Link>
        ))}
        {!customers.length ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-muted-foreground">
              No customers found{query ? ` for “${query}”` : ''}.
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
