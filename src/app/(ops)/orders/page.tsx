import type { Metadata } from 'next';
import Link from 'next/link';
import { Plus } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { MetricCard } from '@/components/operations/metric-card';
import { PageHeader } from '@/components/operations/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { formatPhone, STATE_LABELS } from '@/lib/labels';
import { requireActor } from '@/server/auth/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { listOrdersWithPayments } from '@/server/services/orders';

export const metadata: Metadata = { title: 'Orders' };
export const dynamic = 'force-dynamic';

function paymentBadge(paidCents: number, totalCents: number, state: string) {
  if (state === 'canceled') return <Badge variant="destructive">Canceled</Badge>;
  if (totalCents === 0 || paidCents >= totalCents) return <Badge variant="success">Paid</Badge>;
  if (paidCents > 0) return <Badge variant="warning">Partial</Badge>;
  return <Badge variant="destructive">Unpaid</Badge>;
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const actor = await requireActor(['owner', 'operator', 'driver']);
  const params = await searchParams;
  const date = resolveBusinessDateParam(params.date);
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader
          eyebrow="Order management"
          title="Orders"
          description="Create and manage orders, payments and fulfillment."
        />
        <ConfigurationNotice />
      </div>
    );
  }

  const rows = await listOrdersWithPayments(date);
  const active = rows.filter((row) => row.order.state !== 'canceled');
  const bookedCents = active.reduce((sum, row) => sum + row.totalCents, 0);
  const outstandingCents = active.reduce((sum, row) => sum + Math.max(row.balanceCents, 0), 0);
  const readyCount = active.filter(
    (row) =>
      row.order.items.length > 0 && row.order.items.every((item) => item.kitchenState === 'packed'),
  ).length;
  const canWrite = actor.roles.some((role) => role === 'owner' || role === 'operator');

  return (
    <div>
      <PageHeader
        eyebrow="Order management"
        title="Orders"
        description={`Orders scheduled for ${date}. Payment status is independent of kitchen and delivery progress.`}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Orders"
          value={active.length}
          detail={`${rows.length - active.length} canceled`}
        />
        <MetricCard label="Booked sales" value={formatCents(bookedCents)} />
        <MetricCard
          label="Outstanding"
          value={formatCents(outstandingCents)}
          tone={outstandingCents > 0 ? 'warning' : 'success'}
        />
        <MetricCard label="Kitchen ready" value={`${readyCount}/${active.length}`} />
      </div>

      {canWrite ? (
        <Button
          asChild
          className="mb-5 h-14 w-full rounded-2xl text-base font-black sm:w-auto sm:px-8"
        >
          <Link href={`/orders/new?date=${date}`}>
            <Plus className="size-5" aria-hidden />
            New order
          </Link>
        </Button>
      ) : null}

      <div className="grid gap-3">
        {rows.map((row) => {
          const packed = row.order.items.filter((item) => item.kitchenState === 'packed').length;
          return (
            <Link
              key={row.order._id.toString()}
              href={`/orders/${row.order._id.toString()}`}
              className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="transition-colors hover:border-primary/40">
                <CardContent className="flex flex-wrap items-center gap-x-5 gap-y-2 p-4 sm:p-5">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate text-base font-black">
                      {row.order.customerSnapshot.displayName}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {row.order.orderNumber} · {formatPhone(row.order.customerSnapshot.phoneE164)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary">{STATE_LABELS[row.order.state]}</Badge>
                    <Badge variant="outline" className="capitalize">
                      {row.order.fulfillment}
                    </Badge>
                    {paymentBadge(row.paidCents, row.totalCents, row.order.state)}
                  </div>
                  <div className="flex items-center gap-4 text-sm font-bold">
                    <span className="text-muted-foreground">
                      Kitchen {packed}/{row.order.items.length}
                    </span>
                    <span className="text-base font-black">{formatCents(row.totalCents)}</span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
        {!rows.length ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-muted-foreground">
              No orders scheduled for this date.
              {canWrite ? ' Use “New order” to create the first one.' : ''}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
