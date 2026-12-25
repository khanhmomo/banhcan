import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CustomerForm } from '@/components/operations/forms/customer-form';
import { PageHeader } from '@/components/operations/page-header';
import { requireActor } from '@/server/auth/session';
import { customerDto } from '@/server/dto';
import { getCustomer } from '@/server/services/customers';
import { ServiceError } from '@/server/services/errors';

export const metadata: Metadata = { title: 'Edit customer' };
export const dynamic = 'force-dynamic';

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireActor(['owner', 'operator']);
  const { id } = await params;
  let customer;
  try {
    customer = await getCustomer(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  return (
    <div>
      <PageHeader
        eyebrow="Customer management"
        title={`Edit ${customer.displayName}`}
        description="Changes apply to future orders only. Past orders keep their original customer and address snapshots."
      />
      <CustomerForm customer={customerDto(customer)} />
    </div>
  );
}
