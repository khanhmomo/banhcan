import type { Metadata } from 'next';

import {
  DataManagement,
  type TrashRow,
  type TripTrashRow,
} from '@/components/operations/data-management';
import { PageHeader } from '@/components/operations/page-header';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { listDeletedOrders } from '@/server/services/deletion';
import { listDeletedTrips } from '@/server/services/trips';

export const metadata: Metadata = { title: vi.dataManagement.title };
export const dynamic = 'force-dynamic';

export default async function DataManagementPage() {
  await requireSession();
  const [deleted, deletedTrips] = await Promise.all([listDeletedOrders(), listDeletedTrips()]);
  const trashRows: TrashRow[] = deleted.map((row) => ({
    orderId: row.order._id.toString(),
    orderNumber: row.order.orderNumber,
    customerName: row.order.customerSnapshot.displayName,
    businessDate: row.order.businessDate,
    totalCents: row.totalCents,
    netPaidCents: row.netPaidCents,
    deletedAt: row.order.deletedAt!.toISOString(),
  }));
  const tripTrashRows: TripTrashRow[] = deletedTrips.map((trip) => ({
    tripId: trip._id.toString(),
    tripNumber: trip.tripNumber,
    businessDate: trip.businessDate,
    status: trip.status,
    stopCount: trip.stops.length,
    deliveredCount: trip.stops.filter((stop) => stop.status === 'delivered').length,
    deletedAt: trip.deletedAt!.toISOString(),
  }));

  return (
    <div>
      <PageHeader title={vi.dataManagement.title} />
      <DataManagement trashRows={trashRows} tripTrashRows={tripTrashRows} />
    </div>
  );
}
