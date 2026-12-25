import type { Metadata } from 'next';

import { CustomerForm } from '@/components/operations/forms/customer-form';
import { PageHeader } from '@/components/operations/page-header';
import { requireActor } from '@/server/auth/session';

export const metadata: Metadata = { title: 'New customer' };
export const dynamic = 'force-dynamic';

export default async function NewCustomerPage() {
  await requireActor(['owner', 'operator']);
  return (
    <div>
      <PageHeader
        eyebrow="Customer management"
        title="New customer"
        description="Phone numbers are normalized automatically. Saved addresses autofill future orders."
      />
      <CustomerForm />
    </div>
  );
}
