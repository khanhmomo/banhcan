import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pencil } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { OrderActions } from '@/components/operations/forms/order-actions';
import { PaymentPanel } from '@/components/operations/forms/payment-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { formatPhone, formatTime, PROTEIN_LABELS, STATE_LABELS } from '@/lib/labels';
import { requireActor } from '@/server/auth/session';
import { paymentDto } from '@/server/dto';
import { ServiceError } from '@/server/services/errors';
import { getOrder } from '@/server/services/orders';
import { listPaymentsForOrder, netPaymentCents, orderTotalCents } from '@/server/services/payments';

export const metadata: Metadata = { title: 'Order detail' };
export const dynamic = 'force-dynamic';

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor(['owner', 'operator', 'driver']);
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
  const canWrite = actor.roles.some((role) => role === 'owner' || role === 'operator');
  const canRefund = actor.roles.includes('owner');

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px] lg:items-start">
      <div className="grid min-w-0 gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-black tracking-[0.2em] text-primary uppercase">Order</p>
            <h1 className="mt-1 text-3xl font-black tracking-tight">{order.orderNumber}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Scheduled for {order.businessDate} ·{' '}
              <span className="capitalize">{order.fulfillment}</span>
              {order.requestedWindow
                ? ` · ${order.requestedWindow.startLocal}–${order.requestedWindow.endLocal}`
                : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={order.state === 'canceled' ? 'destructive' : 'secondary'}>
              {STATE_LABELS[order.state]}
            </Badge>
            {canWrite && order.state === 'open' ? (
              <Button asChild variant="outline" className="h-11 rounded-xl font-bold">
                <Link href={`/orders/${order._id.toString()}/edit`}>
                  <Pencil className="size-4" aria-hidden />
                  Edit
                </Link>
              </Button>
            ) : null}
          </div>
        </div>

        {order.state === 'canceled' ? (
          <Card className="border-destructive/40 bg-destructive/5">
            <CardContent className="p-4 text-sm font-bold text-destructive">
              Canceled{order.cancellationReason ? `: ${order.cancellationReason}` : ''}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Customer</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <p className="text-base font-black">{order.customerSnapshot.displayName}</p>
            <p className="text-muted-foreground">{formatPhone(order.customerSnapshot.phoneE164)}</p>
            {order.addressSnapshot ? (
              <p className="font-semibold">
                {order.addressSnapshot.line1}
                {order.addressSnapshot.unit ? ` ${order.addressSnapshot.unit}` : ''},{' '}
                {order.addressSnapshot.city}, {order.addressSnapshot.state}{' '}
                {order.addressSnapshot.postalCode}
              </p>
            ) : null}
            {order.deliveryInstructions ? (
              <p className="rounded-xl bg-muted/50 p-3 font-semibold">
                Delivery: {order.deliveryInstructions}
              </p>
            ) : null}
            {order.customerNotes ? (
              <p className="rounded-xl bg-muted/50 p-3 font-semibold">
                Notes: {order.customerNotes}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Portions</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {order.items.map((item, index) => (
              <div
                key={item.itemId}
                className={`rounded-2xl border p-4 ${
                  item.allergyFlag
                    ? 'border-destructive/50 bg-destructive/5'
                    : item.note
                      ? 'border-warning/50 bg-warning/15'
                      : 'border-border'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-black">
                    {index + 1}. {item.productName}
                  </p>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{PROTEIN_LABELS[item.proteinOption]}</Badge>
                    <Badge
                      variant={
                        item.kitchenState === 'packed'
                          ? 'success'
                          : item.kitchenState === 'prepared'
                            ? 'secondary'
                            : 'warning'
                      }
                    >
                      {item.kitchenState}
                    </Badge>
                    <span className="font-black">{formatCents(item.unitPriceCents)}</span>
                  </div>
                </div>
                {item.note ? (
                  <p
                    className={`mt-2 text-base font-black tracking-wide ${
                      item.allergyFlag ? 'text-destructive' : 'text-foreground'
                    }`}
                  >
                    {item.allergyFlag ? 'ALLERGY — ' : ''}
                    {item.note}
                  </p>
                ) : null}
              </div>
            ))}
            <div className="grid gap-1 border-t border-border pt-3 text-sm font-semibold">
              <div className="flex justify-between">
                <span>Delivery fee</span>
                <span>{formatCents(order.feeCents)}</span>
              </div>
              <div className="flex justify-between">
                <span>Discount</span>
                <span>−{formatCents(order.discountCents)}</span>
              </div>
              <div className="flex justify-between text-lg font-black">
                <span>Total</span>
                <span>{formatCents(totalCents)}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {canWrite ? (
          <OrderActions
            orderId={order._id.toString()}
            version={order.version}
            state={order.state}
          />
        ) : null}
        <p className="text-xs text-muted-foreground">
          Created {formatTime(order.createdAt.toISOString())} · v{order.version}
        </p>
      </div>

      <div className="lg:sticky lg:top-6">
        <PaymentPanel
          orderId={order._id.toString()}
          payments={payments.map(paymentDto)}
          totalCents={totalCents}
          paidCents={paidCents}
          canRefund={canRefund}
          disabled={order.state === 'canceled'}
        />
      </div>
    </div>
  );
}
