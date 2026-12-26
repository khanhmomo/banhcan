import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { OrderForm } from '@/components/operations/forms/order-form';
import { PageHeader } from '@/components/operations/page-header';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { customerDto, orderDto, productDto } from '@/server/dto';
import { getCustomer } from '@/server/services/customers';
import { ServiceError } from '@/server/services/errors';
import { getOrder } from '@/server/services/orders';
import { listActiveProducts } from '@/server/services/products';

export const metadata: Metadata = { title: vi.orderForm.editOrderTitle };
export const dynamic = 'force-dynamic';

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession();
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
    getCustomer(order.customerId.toString()).catch((error: unknown) => {
      if (error instanceof ServiceError && error.code === 'not_found') return null;
      throw error;
    }),
  ]);

  return (
    <div>
      <PageHeader title={`${vi.orderForm.editOrderTitle} ${order.orderNumber}`} />
      <OrderForm
        mode="edit"
        products={products.map(productDto)}
        businessDate={order.businessDate}
        initialCustomers={[]}
        order={orderDto(order)}
        initialCustomer={
          customer
            ? customerDto(customer)
            : // The customer record may be permanently deleted — the order's
              // embedded snapshot still carries enough to identify them.
              {
                id: order.customerId.toString(),
                displayName: order.customerSnapshot.displayName,
                phoneE164: order.customerSnapshot.phoneE164,
                savedAddresses: [],
                version: 0,
                createdAt: order.createdAt.toISOString(),
                updatedAt: order.updatedAt.toISOString(),
              }
        }
      />
    </div>
  );
}
