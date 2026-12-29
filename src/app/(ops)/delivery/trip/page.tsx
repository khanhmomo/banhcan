import type { Metadata } from 'next';
import Link from 'next/link';

import { ActiveTrip } from '@/components/operations/active-trip';
import { vi } from '@/lib/vi';
import { fulfillmentLineLabel, itemFulfillmentQuantity, itemPromotionFreeQuantity, itemQuantity } from '@/lib/menu';
import { requireSession } from '@/server/session';
import { getActiveTrip } from '@/server/services/trips';
import { getDb } from '@/server/db/mongo';
import type { OrderDocument, PaymentEventDocument } from '@/server/db/types';

export const metadata: Metadata = { title: vi.trips.activeTrip };
export const dynamic = 'force-dynamic';

export default async function ActiveTripPage() {
  await requireSession();
  const trip = await getActiveTrip();
  if (!trip) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 place-items-center px-4">
        <div className="rounded-lg border border-border bg-card px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">{vi.trips.noActiveTrip}</p>
          <Link
            href="/delivery"
            className="mt-3 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            {vi.trips.startNewTrip} →
          </Link>
        </div>
      </div>
    );
  }

  // Live payment state per stop order — reflects payments entered on other
  // devices after the trip started.
  const db = await getDb();
  const orderIds = trip.stops.flatMap((stop) => stop.orders.map((order) => order.orderId));
  const [orders, payments] = await Promise.all([
    db
      .collection<OrderDocument>('orders')
      .find({ _id: { $in: orderIds } })
      .toArray(),
    db
      .collection<PaymentEventDocument>('paymentEvents')
      .find({ orderId: { $in: orderIds } })
      .toArray(),
  ]);

  const paidByOrder = new Map<string, number>();
  for (const id of orderIds) paidByOrder.set(id.toString(), 0);
  for (const event of payments) {
    if (event.kind === 'tip' || event.kind === 'tip_reversal') continue;
    const key = event.orderId.toString();
    paidByOrder.set(
      key,
      (paidByOrder.get(key) ?? 0) + (event.kind === 'receipt' ? event.cents : -event.cents),
    );
  }

  const itemsByOrder = new Map<string, Array<{ name: string; note: string; allergy: boolean }>>();
  for (const order of orders) {
    itemsByOrder.set(
      order._id.toString(),
      order.items.map((item) => ({
        name: fulfillmentLineLabel({
          name: item.productName,
          quantity: itemFulfillmentQuantity(item),
          paidQuantity: itemQuantity(item),
          freeQuantity: itemPromotionFreeQuantity(item),
          unitLabel: item.unitLabel,
        }),
        note: item.note,
        allergy: item.allergyFlag,
      })),
    );
  }

  const serialized = {
    tripId: trip._id.toString(),
    tripNumber: trip.tripNumber,
    status: trip.status,
    version: trip.version,
    businessDate: trip.businessDate,
    startedAt: trip.startedAt.toISOString(),
    origin: {
      text: trip.originSnapshot.text,
      formattedAddress: trip.originSnapshot.formattedAddress,
      lat: trip.originSnapshot.lat,
      lng: trip.originSnapshot.lng,
      googleMapsUrl: trip.originSnapshot.googleMapsUrl,
    },
    stops: trip.stops.map((stop) => ({
      stopId: stop.stopId,
      sequence: stop.sequence,
      locationKey: stop.locationKey,
      addressText: stop.addressText,
      formattedAddress: stop.formattedAddress,
      googleMapsUrl: stop.googleMapsUrl,
      lat: stop.lat,
      lng: stop.lng,
      orders: stop.orders.map((entry) => {
        const paid = paidByOrder.get(entry.orderId.toString()) ?? 0;
        return {
          orderId: entry.orderId.toString(),
          orderNumber: entry.orderNumber,
          customerName: entry.customerName,
          customerPhone: entry.customerPhone,
          unit: entry.unit,
          deliveryInstructions: entry.deliveryInstructions,
          itemsSummary: entry.itemsSummary,
          items: itemsByOrder.get(entry.orderId.toString()) ?? [],
          totalCents: entry.totalCents,
          paidCents: paid,
          balanceCents: entry.totalCents - paid,
          requestedWindow: entry.requestedWindow,
          status: entry.status,
          outcome: entry.outcome,
          exceptionType: entry.exceptionType,
          exceptionReason: entry.exceptionReason,
          completedAt: entry.completedAt?.toISOString(),
        };
      }),
    })),
  };

  return <ActiveTrip trip={serialized} />;
}
