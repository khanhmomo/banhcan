import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pencil } from 'lucide-react';

import { PageHeader } from '@/components/operations/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCents } from '@/lib/money';
import { formatPhone, STATE_LABELS } from '@/lib/labels';
import { requireActor } from '@/server/auth/session';
import { getCustomer } from '@/server/services/customers';
import { ServiceError } from '@/server/services/errors';
import { listCustomerOrders } from '@/server/services/orders';
import { orderTotalCents } from '@/server/services/payments';

export const metadata: Metadata = { title: 'Customer detail' };
export const dynamic = 'force-dynamic';

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor(['owner', 'operator', 'driver']);
  const { id } = await params;
  let customer;
  try {
    customer = await getCustomer(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  const orders = await listCustomerOrders(id);
  const canWrite = actor.roles.some((role) => role === 'owner' || role === 'operator');

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          eyebrow="Customer"
          title={customer.displayName}
          description={formatPhone(customer.phoneE164)}
          className="mb-0"
        />
        {canWrite ? (
          <Button asChild variant="outline" className="h-11 rounded-xl font-bold">
            <Link href={`/customers/${id}/edit`}>
              <Pencil className="size-4" aria-hidden />
              Edit
            </Link>
          </Button>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardHeader>
            <CardTitle>Saved addresses</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {customer.savedAddresses.map((address) => (
              <div key={address.id} className="rounded-2xl border border-border p-4 text-sm">
                <p className="font-black">{address.label}</p>
                <p className="mt-1 font-semibold">
                  {address.line1}
                  {address.unit ? ` ${address.unit}` : ''}, {address.city}, {address.state}{' '}
                  {address.postalCode}
                </p>
                {address.notes ? (
                  <p className="mt-1 text-muted-foreground">{address.notes}</p>
                ) : null}
              </div>
            ))}
            {!customer.savedAddresses.length ? (
              <p className="text-sm text-muted-foreground">No saved addresses yet.</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Order history</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {orders.map((order) => (
              <Link
                key={order._id.toString()}
                href={`/orders/${order._id.toString()}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="min-w-0">
                  <p className="font-black">
                    {order.orderNumber} · {order.businessDate}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {order.items.length}{' '}
                    {order.items.length === 1 ? 'portion' : 'portions'} · {order.fulfillment}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={order.state === 'canceled' ? 'destructive' : 'secondary'}>
                    {STATE_LABELS[order.state]}
                  </Badge>
                  <span className="font-black">{formatCents(orderTotalCents(order))}</span>
                </div>
              </Link>
            ))}
            {!orders.length ? (
              <p className="text-sm text-muted-foreground">No orders yet for this customer.</p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
