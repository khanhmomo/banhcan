'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Plus, Trash2, TriangleAlert } from 'lucide-react';

import { createCustomerAction, updateCustomerAction } from '@/server/actions/operations';
import type { CustomerDto } from '@/server/dto';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type AddressDraft = {
  id: string;
  label: string;
  line1: string;
  unit: string;
  city: string;
  state: string;
  postalCode: string;
  notes: string;
};

function blankAddress(): AddressDraft {
  return {
    id: '',
    label: 'Home',
    line1: '',
    unit: '',
    city: '',
    state: 'TX',
    postalCode: '',
    notes: '',
  };
}

const labelClass = 'grid gap-1 text-xs font-medium text-muted-foreground';

export function CustomerForm({ customer }: { customer?: CustomerDto }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [displayName, setDisplayName] = useState(customer?.displayName ?? '');
  const [phone, setPhone] = useState(customer?.phoneE164 ?? '');
  const [addresses, setAddresses] = useState<AddressDraft[]>(
    customer?.savedAddresses.map((address) => ({ ...address })) ?? [],
  );

  function updateAddress(index: number, patch: Partial<AddressDraft>) {
    setAddresses((current) =>
      current.map((address, position) => (position === index ? { ...address, ...patch } : address)),
    );
  }

  function submit() {
    setError('');
    startTransition(async () => {
      const payload = {
        displayName,
        phone,
        savedAddresses: addresses
          .filter((address) => address.line1.trim())
          .map((address) => ({ ...address, label: address.label || 'Home' })),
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
    <div className="grid max-w-2xl gap-4">
      <section className="rounded-lg border border-border bg-card">
        <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">Contact</h2>
        <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
          <label className={labelClass}>
            Name
            <Input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              autoComplete="off"
            />
          </label>
          <label className={labelClass}>
            Phone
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

      <section className="rounded-lg border border-border bg-card">
        <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
          Saved delivery addresses
        </h2>
        <div className="grid gap-3 px-4 py-3">
          {addresses.map((address, index) => (
            <div key={index} className="grid gap-2 rounded-md border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">Address {index + 1}</p>
                <button
                  type="button"
                  className="flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() =>
                    setAddresses((current) => current.filter((_, position) => position !== index))
                  }
                  aria-label={`Remove address ${index + 1}`}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
                <label className={labelClass}>
                  Label
                  <Input
                    value={address.label}
                    onChange={(event) => updateAddress(index, { label: event.target.value })}
                  />
                </label>
                <label className={labelClass}>
                  Street address
                  <Input
                    value={address.line1}
                    onChange={(event) => updateAddress(index, { line1: event.target.value })}
                  />
                </label>
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_5rem_6rem_6rem]">
                <label className={labelClass}>
                  City
                  <Input
                    value={address.city}
                    onChange={(event) => updateAddress(index, { city: event.target.value })}
                  />
                </label>
                <label className={labelClass}>
                  State
                  <Input
                    value={address.state}
                    onChange={(event) => updateAddress(index, { state: event.target.value })}
                  />
                </label>
                <label className={labelClass}>
                  ZIP
                  <Input
                    value={address.postalCode}
                    onChange={(event) => updateAddress(index, { postalCode: event.target.value })}
                    inputMode="numeric"
                  />
                </label>
                <label className={labelClass}>
                  Unit
                  <Input
                    value={address.unit}
                    onChange={(event) => updateAddress(index, { unit: event.target.value })}
                  />
                </label>
              </div>
              <label className={labelClass}>
                Address notes
                <Input
                  value={address.notes}
                  onChange={(event) => updateAddress(index, { notes: event.target.value })}
                  placeholder="Gate code, parking notes…"
                />
              </label>
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAddresses((current) => [...current, blankAddress()])}
            >
              <Plus aria-hidden />
              Add address
            </Button>
          </div>
        </div>
      </section>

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
          {pending ? 'Saving…' : customer ? 'Save customer' : 'Create customer'}
        </Button>
      </div>
    </div>
  );
}
