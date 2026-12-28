import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pencil } from 'lucide-react';

import { DeleteCustomerPanel } from '@/components/operations/forms/delete-customer-panel';
import { PageHeader } from '@/components/operations/page-header';
import { Button } from '@/components/ui/button';
import { formatCents } from '@/lib/money';
import { formatPhone } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { vi } from '@/lib/vi';
import { formatBusinessDate } from '@/lib/labels';
import { requireSession } from '@/server/session';
import { getCustomer } from '@/server/services/customers';
import { ServiceError } from '@/server/services/errors';
import { listCustomerOrders } from '@/server/services/orders';
import { orderTotalCents } from '@/server/services/payments';

export const metadata: Metadata = { title: vi.customers.title };
export const dynamic = 'force-dynamic';

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  let customer;
  try {
    customer = await getCustomer(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  if (customer.deletedAt) notFound();
  const orders = await listCustomerOrders(id);

  return (
    <div>
      <PageHeader
        title={customer.displayName}
        actions={
          <Button asChild variant="outline" size="sm" className="h-8">
            <Link href={`/customers/${id}/edit`}>
              <Pencil className="size-3.5" aria-hidden />
              {vi.common.edit}
            </Link>
          </Button>
        }
      />
      {customer.phoneE164 ? (
        <p className="-mt-2 mb-4 text-sm text-muted-foreground tabular-nums">
          {formatPhone(customer.phoneE164)}
        </p>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:items-start">
        <section className="rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
            {vi.customers.savedAddresses}
          </h2>
          {customer.savedAddresses.length ? (
            <ul className="divide-y divide-border/60">
              {customer.savedAddresses.map((address) => (
                <li key={address.id} className="px-4 py-2.5 text-sm">
                  <p className="text-xs font-medium text-muted-foreground">{address.label}</p>
                  <p className="mt-0.5">
                    {address.line1}
                    {address.unit ? ` ${address.unit}` : ''}, {address.city}, {address.state}{' '}
                    {address.postalCode}
                  </p>
                  {address.notes ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">{address.notes}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-4 text-sm text-muted-foreground">
              {vi.customers.noSavedAddresses}
            </p>
          )}
        </section>

        <section className="rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
            {vi.customers.orderHistory}
          </h2>
          {orders.length ? (
            <ul className="divide-y divide-border/60">
              {orders.map((order) => (
                <li key={order._id.toString()}>
                  <Link
                    href={`/orders/${order._id.toString()}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm outline-none hover:bg-accent/50 focus-visible:bg-accent"
                  >
                    <div className="min-w-0">
                      <p className="font-medium tabular-nums">
                        {order.orderNumber}
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          {formatBusinessDate(order.businessDate)}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {order.items.reduce((sum, item) => sum + (item.quantity ?? 1), 0)} {vi.customers.portionsCount} ·{' '}
                        {vi.fulfillment[order.fulfillment]}
                        {order.state === 'canceled' ? (
                          <span className="text-destructive">
                            {' '}
                            · {vi.paymentStates.canceled.toLowerCase()}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 font-medium tabular-nums',
                        order.state === 'canceled' && 'text-muted-foreground line-through',
                      )}
                    >
                      {formatCents(orderTotalCents(order))}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-4 text-sm text-muted-foreground">{vi.customers.noOrders}</p>
          )}
        </section>
      </div>
      <div className="mt-4">
        <DeleteCustomerPanel customerId={id} orderCount={orders.length} />
      </div>
    </div>
  );
}
