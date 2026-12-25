import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pencil, TriangleAlert } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { OrderActions } from '@/components/operations/forms/order-actions';
import { PaymentPanel } from '@/components/operations/forms/payment-panel';
import { Button } from '@/components/ui/button';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { formatPhone, formatDateTime, PROTEIN_LABELS, STATE_LABELS } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { requireSession } from '@/server/session';
import { paymentDto } from '@/server/dto';
import { ServiceError } from '@/server/services/errors';
import { getOrder } from '@/server/services/orders';
import { listPaymentsForOrder, netPaymentCents, orderTotalCents } from '@/server/services/payments';

export const metadata: Metadata = { title: 'Order detail' };
export const dynamic = 'force-dynamic';

const kitchenStateLabel: Record<string, string> = {
  pending: 'Pending',
  prepared: 'Prepared',
  packed: 'Packed',
};

const kitchenStateTone: Record<string, string> = {
  pending: 'text-muted-foreground',
  prepared: 'text-warning',
  packed: 'text-success',
};

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  if (!getServerEnv().MONGODB_URI) return <ConfigurationNotice />;

  let order;
  try {
    order = await getOrder(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  const payments = await listPaymentsForOrder(order._id);
  const totalCents = orderTotalCents(order);
  const paidCents = netPaymentCents(payments);
  const subtotalCents = order.items.reduce((sum, item) => sum + item.unitPriceCents, 0);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-lg font-semibold tracking-tight tabular-nums">{order.orderNumber}</h1>
          <span className="text-sm text-muted-foreground">
            {order.businessDate} · <span className="capitalize">{order.fulfillment}</span>
            {order.requestedWindow
              ? ` · ${order.requestedWindow.startLocal}${order.requestedWindow.endLocal ? `–${order.requestedWindow.endLocal}` : ''}`
              : ''}
          </span>
          <span
            className={cn(
              'text-xs font-medium',
              order.state === 'canceled' ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {STATE_LABELS[order.state]}
          </span>
        </div>
        {order.state === 'open' ? (
          <Button asChild variant="outline" size="sm" className="h-8">
            <Link href={`/orders/${order._id.toString()}/edit`}>
              <Pencil className="size-3.5" aria-hidden />
              Edit
            </Link>
          </Button>
        ) : null}
      </div>

      {order.state === 'canceled' ? (
        <p className="mb-4 flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Canceled{order.cancellationReason ? ` — ${order.cancellationReason}` : ''}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_340px] lg:items-start">
        <div className="grid min-w-0 gap-4">
          {/* Customer */}
          <section className="rounded-lg border border-border bg-card">
            <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">Customer</h2>
            <div className="grid gap-1.5 px-4 py-3 text-sm">
              <p className="font-medium">{order.customerSnapshot.displayName}</p>
              <p className="text-muted-foreground tabular-nums">
                {formatPhone(order.customerSnapshot.phoneE164)}
              </p>
              {order.addressSnapshot ? (
                <p className="text-muted-foreground">
                  {order.addressSnapshot.line1}
                  {order.addressSnapshot.unit ? ` ${order.addressSnapshot.unit}` : ''},{' '}
                  {order.addressSnapshot.city}, {order.addressSnapshot.state}{' '}
                  {order.addressSnapshot.postalCode}
                </p>
              ) : null}
              {order.deliveryInstructions ? (
                <p className="mt-1 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs leading-5">
                  <span className="font-medium">Delivery:</span> {order.deliveryInstructions}
                </p>
              ) : null}
              {order.customerNotes ? (
                <p className="mt-1 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs leading-5">
                  <span className="font-medium">Notes:</span> {order.customerNotes}
                </p>
              ) : null}
            </div>
          </section>

          {/* Portions */}
          <section className="rounded-lg border border-border bg-card">
            <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">Portions</h2>
            <ul className="divide-y divide-border/60">
              {order.items.map((item, index) => (
                <li key={item.itemId} className="px-4 py-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {index + 1}
                      </span>
                      <span className="text-sm font-medium">{item.productName}</span>
                      {item.proteinOption !== 'regular' ? (
                        <span className="text-xs text-muted-foreground">
                          {PROTEIN_LABELS[item.proteinOption]}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-baseline gap-3">
                      <span
                        className={cn('text-xs font-medium', kitchenStateTone[item.kitchenState])}
                      >
                        {kitchenStateLabel[item.kitchenState]}
                      </span>
                      <span className="text-sm font-medium tabular-nums">
                        {formatCents(item.unitPriceCents)}
                      </span>
                    </div>
                  </div>
                  {item.note ? (
                    <p
                      className={cn(
                        'mt-1 flex items-start gap-1 text-sm leading-snug',
                        item.allergyFlag
                          ? 'font-semibold text-destructive'
                          : 'text-muted-foreground',
                      )}
                    >
                      {item.allergyFlag ? (
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      ) : null}
                      {item.allergyFlag ? 'Allergy: ' : ''}
                      {item.note}
                    </p>
                  ) : item.allergyFlag ? (
                    <p className="mt-1 flex items-start gap-1 text-sm font-semibold text-destructive">
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      Allergy flagged — confirm instructions with the customer
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            <dl className="grid gap-1 border-t border-border px-4 py-3 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <dt>Subtotal</dt>
                <dd className="tabular-nums">{formatCents(subtotalCents)}</dd>
              </div>
              {order.feeCents ? (
                <div className="flex justify-between text-muted-foreground">
                  <dt>Delivery fee</dt>
                  <dd className="tabular-nums">{formatCents(order.feeCents)}</dd>
                </div>
              ) : null}
              {order.discountCents ? (
                <div className="flex justify-between text-muted-foreground">
                  <dt>Discount</dt>
                  <dd className="tabular-nums">−{formatCents(order.discountCents)}</dd>
                </div>
              ) : null}
              <div className="mt-1 flex justify-between border-t border-border/60 pt-1.5 font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatCents(totalCents)}</dd>
              </div>
            </dl>
          </section>

          <OrderActions
            orderId={order._id.toString()}
            version={order.version}
            state={order.state}
          />

          <p className="text-xs text-muted-foreground">
            Created {formatDateTime(order.createdAt.toISOString())} · v{order.version}
          </p>
        </div>

        <div className="lg:sticky lg:top-5">
          <PaymentPanel
            orderId={order._id.toString()}
            payments={payments.map(paymentDto)}
            totalCents={totalCents}
            paidCents={paidCents}
            disabled={order.state === 'canceled'}
          />
        </div>
      </div>
    </div>
  );
}
