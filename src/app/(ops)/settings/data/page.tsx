import type { Metadata } from 'next';

import { DataManagement, type TrashRow } from '@/components/operations/data-management';
import { PageHeader } from '@/components/operations/page-header';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { listDeletedOrders } from '@/server/services/deletion';

export const metadata: Metadata = { title: vi.dataManagement.title };
export const dynamic = 'force-dynamic';

export default async function DataManagementPage() {
  await requireSession();
  const deleted = await listDeletedOrders();
  const trashRows: TrashRow[] = deleted.map((row) => ({
    orderId: row.order._id.toString(),
    orderNumber: row.order.orderNumber,
    customerName: row.order.customerSnapshot.displayName,
    businessDate: row.order.businessDate,
    totalCents: row.totalCents,
    netPaidCents: row.netPaidCents,
    deletedAt: row.order.deletedAt!.toISOString(),
  }));

  return (
    <div>
      <PageHeader title={vi.dataManagement.title} />
      <DataManagement trashRows={trashRows} />
    </div>
  );
}
