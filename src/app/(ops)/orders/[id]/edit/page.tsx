import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { OrderForm } from '@/components/operations/forms/order-form';
import { PageHeader } from '@/components/operations/page-header';
import { requireActor } from '@/server/auth/session';
import { customerDto, orderDto, productDto } from '@/server/dto';
import { getCustomer } from '@/server/services/customers';
import { ServiceError } from '@/server/services/errors';
import { getOrder } from '@/server/services/orders';
import { listActiveProducts } from '@/server/services/products';

export const metadata: Metadata = { title: 'Edit order' };
export const dynamic = 'force-dynamic';

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireActor(['owner', 'operator']);
  const { id } = await params;
  let order;
  try {
    order = await getOrder(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  if (order.state !== 'open') redirect(`/orders/${id}`);
  const [products, customer] = await Promise.all([
    listActiveProducts(),
    getCustomer(order.customerId.toString()),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Order entry"
        title={`Edit ${order.orderNumber}`}
        description="Changing portion instructions resets that portion's kitchen progress. Totals cannot drop below payments already collected."
      />
      <OrderForm
        mode="edit"
        products={products.map(productDto)}
        businessDate={order.businessDate}
        initialCustomers={[]}
        order={orderDto(order)}
        initialCustomer={customerDto(customer)}
      />
    </div>
  );
}
