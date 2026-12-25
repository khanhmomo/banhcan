import type { Metadata } from 'next';

import { CustomerForm } from '@/components/operations/forms/customer-form';
import { PageHeader } from '@/components/operations/page-header';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';

export const metadata: Metadata = { title: vi.customers.newCustomer };
export const dynamic = 'force-dynamic';

export default async function NewCustomerPage() {
  await requireSession();
  return (
    <div>
      <PageHeader title={vi.customers.newCustomer} />
      <CustomerForm />
    </div>
  );
}
