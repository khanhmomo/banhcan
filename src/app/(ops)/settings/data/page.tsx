import type { Metadata } from 'next';

import {
  DataManagement,
  type CustomerTrashRow,
  type TrashRow,
  type TripTrashRow,
} from '@/components/operations/data-management';
import { PageHeader } from '@/components/operations/page-header';
import { formatPhone } from '@/lib/labels';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { listDeletedCustomers } from '@/server/services/customers';
import { listDeletedOrders } from '@/server/services/deletion';
import { listDeletedTrips } from '@/server/services/trips';

export const metadata: Metadata = { title: vi.dataManagement.title };
export const dynamic = 'force-dynamic';

export default async function DataManagementPage() {
  await requireSession();
  const [deleted, deletedTrips, deletedCustomers] = await Promise.all([
    listDeletedOrders(),
    listDeletedTrips(),
    listDeletedCustomers(),
  ]);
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
    deliveredCount: trip.stops.flatMap((stop) => stop.orders).filter((order) => order.status === 'delivered').length,
    deletedAt: trip.deletedAt!.toISOString(),
  }));

  const customerTrashRows: CustomerTrashRow[] = deletedCustomers.map((customer) => ({
    customerId: customer._id.toString(),
    displayName: customer.displayName,
    phone: formatPhone(customer.phoneE164),
    deletedAt: customer.deletedAt!.toISOString(),
  }));

  return (
    <div>
      <PageHeader title={vi.dataManagement.title} />
      <DataManagement
        trashRows={trashRows}
        tripTrashRows={tripTrashRows}
        customerTrashRows={customerTrashRows}
      />
    </div>
  );
}
