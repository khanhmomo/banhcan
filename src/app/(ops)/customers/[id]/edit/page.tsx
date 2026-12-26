import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CustomerForm } from '@/components/operations/forms/customer-form';
import { PageHeader } from '@/components/operations/page-header';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { customerDto } from '@/server/dto';
import { getCustomer } from '@/server/services/customers';
import { ServiceError } from '@/server/services/errors';

export const metadata: Metadata = { title: vi.customers.editCustomer };
export const dynamic = 'force-dynamic';

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  let customer;
  try {
    customer = await getCustomer(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  }
  if (customer.deletedAt) notFound();
  return (
    <div>
      <PageHeader title={`${vi.customers.editCustomer} — ${customer.displayName}`} />
      <CustomerForm customer={customerDto(customer)} />
    </div>
  );
}
