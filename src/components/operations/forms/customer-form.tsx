'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { TriangleAlert } from 'lucide-react';

import { vi } from '@/lib/vi';
import { useUnsavedWork } from '@/lib/unsaved-work';
import { createCustomerAction, updateCustomerAction } from '@/server/actions/operations';
import type { CustomerDto } from '@/server/dto';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const labelClass = 'grid grid-cols-[minmax(0,1fr)] gap-1 text-xs font-medium text-muted-foreground';

export function CustomerForm({ customer }: { customer?: CustomerDto }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [displayName, setDisplayName] = useState(customer?.displayName ?? '');
  const [phone, setPhone] = useState(customer?.phoneE164 ?? '');
  useUnsavedWork(
    'customerForm',
    pending ||
      displayName !== (customer?.displayName ?? '') ||
      phone !== (customer?.phoneE164 ?? ''),
    vi.pwa.unsavedCustomerForm,
  );

  function submit() {
    setError('');
    startTransition(async () => {
      const payload = {
        displayName,
        phone,
        savedAddresses: [],
      };
      const result = customer
        ? await updateCustomerAction(customer.id, {
            ...payload,
            expectedVersion: customer.version,
          })
        : await createCustomerAction(payload);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/customers/${result.id}`);
      router.refresh();
    });
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] max-w-2xl gap-4">
      <section className="rounded-lg border border-border bg-card">
        <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
          {vi.customers.contactSection}
        </h2>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 px-4 py-3 sm:grid-cols-2">
          <label className={labelClass}>
            {vi.customers.nameLabel}
            <Input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              autoComplete="off"
            />
          </label>
          <label className={labelClass}>
            {vi.customers.phoneLabel}
            <Input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              inputMode="tel"
              autoComplete="off"
              placeholder="(713) 555-0100"
            />
          </label>
        </div>
      </section>

      <p className="text-xs text-muted-foreground">{vi.customers.locationsNote}</p>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      <div>
        <Button type="button" className="h-10 px-6" disabled={pending} onClick={submit}>
          {pending
            ? vi.common.saving
            : customer
              ? vi.customers.saveCustomer
              : vi.customers.createCustomer}
        </Button>
      </div>
    </div>
  );
}
