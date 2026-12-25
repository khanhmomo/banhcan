import type { Metadata } from 'next';

import { OrderForm } from '@/components/operations/forms/order-form';
import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { PageHeader } from '@/components/operations/page-header';
import { getServerEnv } from '@/lib/env';
import { vi } from '@/lib/vi';
import { formatBusinessDate } from '@/lib/labels';
import { requireSession } from '@/server/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { customerDto, productDto } from '@/server/dto';
import { listCustomers } from '@/server/services/customers';
import { listActiveProducts } from '@/server/services/products';

export const metadata: Metadata = { title: vi.orders.newOrder };
export const dynamic = 'force-dynamic';

export default async function NewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requireSession();
  const params = await searchParams;
  const date = resolveBusinessDateParam(params.date);
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader title={vi.orders.newOrder} />
        <ConfigurationNotice />
      </div>
    );
  }
  const [products, customers] = await Promise.all([listActiveProducts(), listCustomers('', 15)]);
  return (
    <div>
      <PageHeader title={`${vi.orders.newOrder} — ${formatBusinessDate(date)}`} />
      <OrderForm
        mode="create"
        products={products.map(productDto)}
        businessDate={date}
        initialCustomers={customers.map(customerDto)}
      />
    </div>
  );
}
