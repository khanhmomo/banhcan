import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalLink, MapPin, Pencil, TriangleAlert } from 'lucide-react';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { OrderActions } from '@/components/operations/forms/order-actions';
import { DeleteOrderPanel } from '@/components/operations/forms/delete-order-panel';
import { PaymentPanel } from '@/components/operations/forms/payment-panel';
import { ResolveLocationPanel } from '@/components/operations/forms/resolve-location-panel';
import { Button } from '@/components/ui/button';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import {
  formatBusinessDate,
  formatDateTime,
  formatPhone,
  PROTEIN_LABELS,
  STATE_LABELS,
} from '@/lib/labels';
import { cn } from '@/lib/utils';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { paymentDto } from '@/server/dto';
import { ServiceError } from '@/server/services/errors';
import { getOrder } from '@/server/services/orders';
import { listPaymentsForOrder, netPaymentCents, orderTotalCents } from '@/server/services/payments';
import { isRoutable } from '@/server/services/locations';
import { displayLocationText } from '@/lib/location-display';
import {
  fulfillmentLineLabel,
  itemFulfillmentQuantity,
  itemPromotionFreeQuantity,
  itemQuantity,
} from '@/lib/menu';

export const metadata: Metadata = { title: vi.orderDetail.title };
export const dynamic = 'force-dynamic';

const kitchenStateLabel: Record<string, string> = { ...vi.kitchenStates };

const kitchenStateTone: Record<string, string> = {
  pending: 'text-muted-foreground',
  prepared: 'text-warning',
  packed: 'text-success',
};

function quantityLabel(item: {
  productName: string;
  quantity?: number;
  unitLabel?: string;
  promotionFreeQuantity?: number;
  fulfillmentQuantity?: number;
}) {
  const freeQuantity = itemPromotionFreeQuantity(item);
  if (!freeQuantity) {
    const quantity = itemQuantity(item);
    return `${quantity > 1 ? `${quantity}× ` : ''}${item.productName}`;
  }
  return fulfillmentLineLabel({
    name: item.productName,
    quantity: itemFulfillmentQuantity(item),
    paidQuantity: itemQuantity(item),
    freeQuantity,
    unitLabel: item.unitLabel,
  });
}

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
  const subtotalCents = order.items.reduce((sum, item) => sum + item.unitPriceCents * (item.quantity ?? 1), 0);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-lg font-semibold tracking-tight tabular-nums">{order.orderNumber}</h1>
          <span className="text-sm text-muted-foreground">
            {formatBusinessDate(order.businessDate)} ·{' '}
            <span>{vi.fulfillment[order.fulfillment]}</span>
            {(order.deliveryTimeLocal ?? order.requestedWindow?.startLocal)
              ? ` · ${order.deliveryTimeLocal ?? order.requestedWindow?.startLocal}`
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
          {order.deletedAt ? (
            <span className="rounded-sm bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
              {vi.dataManagement.trashTitle}
            </span>
          ) : null}
        </div>
        {order.state === 'open' ? (
          <Button asChild variant="outline" size="sm" className="h-8">
            <Link href={`/orders/${order._id.toString()}/edit`}>
              <Pencil className="size-3.5" aria-hidden />
              {vi.common.edit}
            </Link>
          </Button>
        ) : null}
      </div>

      {order.state === 'canceled' ? (
        <p className="mb-4 flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {vi.paymentStates.canceled}
          {order.cancellationReason ? ` — ${order.cancellationReason}` : ''}
        </p>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[1fr_340px] lg:items-start">
        <div className="grid grid-cols-[minmax(0,1fr)] min-w-0 gap-4">
          {/* Customer */}
          <section className="rounded-lg border border-border bg-card">
            <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
              {vi.orderDetail.customer}
            </h2>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 px-4 py-3 text-sm">
              <p className="font-medium">{order.customerSnapshot.displayName}</p>
              {order.customerSnapshot.phoneE164 ? (
                <p className="text-muted-foreground tabular-nums">
                  {formatPhone(order.customerSnapshot.phoneE164)}
                </p>
              ) : null}
              {order.addressSnapshot && !order.locationSnapshot ? (
                <p className="text-muted-foreground">
                  {order.addressSnapshot.line1}
                  {order.addressSnapshot.unit ? ` ${order.addressSnapshot.unit}` : ''},{' '}
                  {order.addressSnapshot.city}, {order.addressSnapshot.state}{' '}
                  {order.addressSnapshot.postalCode}
                </p>
              ) : null}
              {order.deliveryInstructions ? (
                <p className="mt-1 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs leading-5">
                  <span className="font-medium">{vi.orderDetail.deliveryPrefix}</span>{' '}
                  {order.deliveryInstructions}
                </p>
              ) : null}
              {order.customerNotes ? (
                <p className="mt-1 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs leading-5">
                  <span className="font-medium">{vi.orderDetail.notesPrefix}</span>{' '}
                  {order.customerNotes}
                </p>
              ) : null}
            </div>
          </section>

          {/* Delivery location */}
          {order.fulfillment === 'delivery' ? (
            <section className="rounded-lg border border-border bg-card">
              <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
                {vi.orderDetail.deliveryLocation}
              </h2>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-2 px-4 py-3">
                {order.locationSnapshot ? (
                  <>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <p className="min-w-0 text-sm font-medium break-words">
                        {displayLocationText(order.locationSnapshot)}
                        {order.locationSnapshot.unit ? (
                          <span className="text-muted-foreground">
                            {' '}
                            · {order.locationSnapshot.unit}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    {order.locationSnapshot.formattedAddress &&
                    order.locationSnapshot.formattedAddress !== order.locationSnapshot.text ? (
                      <p className="text-xs text-muted-foreground">
                        {order.locationSnapshot.formattedAddress}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {isRoutable(order.locationSnapshot) ? (
                        <span className="font-medium text-success">
                          {vi.orderDetail.confirmedForDelivery}
                        </span>
                      ) : order.locationSnapshot.resolution === 'unresolved' ? (
                        <span className="flex items-center gap-1 font-medium text-amber-700">
                          <TriangleAlert className="size-3.5" aria-hidden />
                          {vi.orderDetail.addressRequired}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 font-medium text-amber-700">
                          <TriangleAlert className="size-3.5" aria-hidden />
                          {order.locationSnapshot.resolution === 'street'
                            ? vi.orderDetail.streetNeedsConfirm
                            : vi.orderDetail.linkNeedsConfirm}
                        </span>
                      )}
                      {order.locationSnapshot.resolution === 'saved' ? (
                        <span className="text-muted-foreground">
                          {vi.orderDetail.savedLocation}
                        </span>
                      ) : null}
                      {order.locationSnapshot.googleMapsUrl ? (
                        <a
                          href={order.locationSnapshot.googleMapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ExternalLink className="size-3" aria-hidden />
                          {vi.orderDetail.openInMaps}
                        </a>
                      ) : null}
                    </div>
                    {!isRoutable(order.locationSnapshot) &&
                    order.state !== 'canceled' &&
                    order.state !== 'delivered' &&
                    order.state !== 'picked_up' ? (
                      <ResolveLocationPanel
                        orderId={order._id.toString()}
                        expectedVersion={order.version}
                        currentText={order.locationSnapshot.text}
                      />
                    ) : null}
                  </>
                ) : (
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                    <p className="flex items-center gap-1.5 text-sm text-amber-700">
                      <TriangleAlert className="size-4" aria-hidden />
                      {vi.orderDetail.noLocation}
                    </p>
                    {order.state !== 'canceled' ? (
                      <ResolveLocationPanel
                        orderId={order._id.toString()}
                        expectedVersion={order.version}
                        currentText=""
                      />
                    ) : null}
                  </div>
                )}
              </div>
            </section>
          ) : null}

          {/* Portions */}
          <section className="rounded-lg border border-border bg-card">
            <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
              {vi.orderDetail.portions}
            </h2>
            <ul className="divide-y divide-border/60">
              {order.items.map((item, index) => (
                <li key={item.itemId} className="px-4 py-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {index + 1}
                      </span>
                      <span className="text-sm font-medium">{quantityLabel(item)}</span>
                      {item.proteinOption && item.proteinOption !== 'regular' ? (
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
                        {formatCents(item.unitPriceCents * (item.quantity ?? 1))}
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
                      {item.allergyFlag ? vi.orderDetail.allergyLabel : ''}
                      {item.note}
                    </p>
                  ) : item.allergyFlag ? (
                    <p className="mt-1 flex items-start gap-1 text-sm font-semibold text-destructive">
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      {vi.orderDetail.allergyConfirm}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            <dl className="grid grid-cols-[minmax(0,1fr)] gap-1 border-t border-border px-4 py-3 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <dt>{vi.common.subtotal}</dt>
                <dd className="tabular-nums">{formatCents(subtotalCents)}</dd>
              </div>
              {order.feeCents ? (
                <div className="flex justify-between text-muted-foreground">
                  <dt>{vi.orderForm.deliveryFee}</dt>
                  <dd className="tabular-nums">{formatCents(order.feeCents)}</dd>
                </div>
              ) : null}
              {order.discountCents ? (
                <div className="flex justify-between text-muted-foreground">
                  <dt>{vi.orderForm.discount}</dt>
                  <dd className="tabular-nums">−{formatCents(order.discountCents)}</dd>
                </div>
              ) : null}
              <div className="mt-1 flex justify-between border-t border-border/60 pt-1.5 font-semibold">
                <dt>{vi.common.total}</dt>
                <dd className="tabular-nums">{formatCents(totalCents)}</dd>
              </div>
            </dl>
          </section>

          <OrderActions
            orderId={order._id.toString()}
            version={order.version}
            state={order.state}
          />
          {!order.deletedAt && !order.tripId && order.state !== 'assigned' ? (
            <DeleteOrderPanel orderId={order._id.toString()} />
          ) : null}

          <p className="text-xs text-muted-foreground">
            {vi.orderDetail.createdAt} {formatDateTime(order.createdAt.toISOString())} · v
            {order.version}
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
