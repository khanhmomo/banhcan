import type { Metadata } from 'next';
import Link from 'next/link';

import { PageHeader } from '@/components/operations/page-header';
import { ActiveTrip } from '@/components/operations/active-trip';
import { vi } from '@/lib/vi';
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
      <div>
        <PageHeader title={vi.trips.activeTrip} />
        <div className="rounded-lg border border-border bg-card px-4 py-10 text-center">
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
  const orderIds = trip.stops.map((stop) => stop.orderId);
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
        name: item.productName,
        note: item.note,
        allergy: item.allergyFlag,
      })),
    );
  }

  const serialized = {
    tripId: trip._id.toString(),
    tripNumber: trip.tripNumber,
    status: trip.status,
    isTest: trip.isTest,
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
    stops: trip.stops.map((stop) => {
      const paid = paidByOrder.get(stop.orderId.toString()) ?? 0;
      return {
        stopId: stop.stopId,
        orderId: stop.orderId.toString(),
        sequence: stop.sequence,
        status: stop.status,
        orderNumber: stop.orderNumber,
        customerName: stop.customerName,
        customerPhone: stop.customerPhone,
        addressText: stop.addressText,
        formattedAddress: stop.formattedAddress,
        googleMapsUrl: stop.googleMapsUrl,
        lat: stop.lat,
        lng: stop.lng,
        unit: stop.unit,
        deliveryInstructions: stop.deliveryInstructions,
        itemsSummary: stop.itemsSummary,
        items: itemsByOrder.get(stop.orderId.toString()) ?? [],
        totalCents: stop.totalCents,
        paidCents: paid,
        balanceCents: stop.totalCents - paid,
        requestedWindow: stop.requestedWindow,
        exceptionType: stop.exceptionType,
        exceptionReason: stop.exceptionReason,
        completedAt: stop.completedAt?.toISOString(),
      };
    }),
  };

  return (
    <div>
      <PageHeader title={`${vi.trips.tripNumber} ${trip.tripNumber}`} />
      <ActiveTrip trip={serialized} />
    </div>
  );
}
