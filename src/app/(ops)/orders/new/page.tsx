import type { Metadata } from 'next';

import { OrderForm } from '@/components/operations/forms/order-form';
import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { PageHeader } from '@/components/operations/page-header';
import { getServerEnv } from '@/lib/env';
import { requireActor } from '@/server/auth/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { customerDto, productDto } from '@/server/dto';
import { listCustomers } from '@/server/services/customers';
import { listActiveProducts } from '@/server/services/products';

export const metadata: Metadata = { title: 'New order' };
export const dynamic = 'force-dynamic';

export default async function NewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requireActor(['owner', 'operator']);
  const params = await searchParams;
  const date = resolveBusinessDateParam(params.date);
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader eyebrow="Order entry" title="New order" description="Create an order." />
        <ConfigurationNotice />
      </div>
    );
  }
  const [products, customers] = await Promise.all([listActiveProducts(), listCustomers('', 15)]);
  return (
    <div>
      <PageHeader
        eyebrow="Order entry"
        title="New order"
        description={`Fast entry for ${date}. Each portion carries its own instructions and kitchen state.`}
      />
      <OrderForm
        mode="create"
        products={products.map(productDto)}
        businessDate={date}
        initialCustomers={customers.map(customerDto)}
      />
    </div>
  );
}
