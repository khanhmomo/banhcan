import type { Metadata } from 'next';

import { CustomerForm } from '@/components/operations/forms/customer-form';
import { PageHeader } from '@/components/operations/page-header';
import { requireSession } from '@/server/session';

export const metadata: Metadata = { title: 'New customer' };
export const dynamic = 'force-dynamic';

export default async function NewCustomerPage() {
  await requireSession();
  return (
    <div>
      <PageHeader title="New customer" />
      <CustomerForm />
    </div>
  );
}
