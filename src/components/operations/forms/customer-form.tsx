'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Plus, Trash2, TriangleAlert } from 'lucide-react';

import { createCustomerAction, updateCustomerAction } from '@/server/actions/operations';
import type { CustomerDto } from '@/server/dto';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

const inputClass = 'h-12 rounded-xl bg-background text-base';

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
    <div className="grid max-w-3xl gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Contact</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-bold">
            Name
            <Input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              className={inputClass}
              autoComplete="off"
            />
          </label>
          <label className="grid gap-1 text-sm font-bold">
            Phone
            <Input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className={inputClass}
              inputMode="tel"
              autoComplete="off"
              placeholder="(713) 555-0100"
            />
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Saved delivery addresses</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {addresses.map((address, index) => (
            <div key={index} className="grid gap-3 rounded-2xl border border-border p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-black">Address {index + 1}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-10 rounded-xl text-destructive"
                  onClick={() =>
                    setAddresses((current) => current.filter((_, position) => position !== index))
                  }
                  aria-label={`Remove address ${index + 1}`}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                <label className="grid gap-1 text-sm font-bold">
                  Label
                  <Input
                    value={address.label}
                    onChange={(event) => updateAddress(index, { label: event.target.value })}
                    className={inputClass}
                  />
                </label>
                <label className="grid gap-1 text-sm font-bold">
                  Street address
                  <Input
                    value={address.line1}
                    onChange={(event) => updateAddress(index, { line1: event.target.value })}
                    className={inputClass}
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_100px_110px_110px]">
                <label className="grid gap-1 text-sm font-bold">
                  City
                  <Input
                    value={address.city}
                    onChange={(event) => updateAddress(index, { city: event.target.value })}
                    className={inputClass}
                  />
                </label>
                <label className="grid gap-1 text-sm font-bold">
                  State
                  <Input
                    value={address.state}
                    onChange={(event) => updateAddress(index, { state: event.target.value })}
                    className={inputClass}
                  />
                </label>
                <label className="grid gap-1 text-sm font-bold">
                  ZIP
                  <Input
                    value={address.postalCode}
                    onChange={(event) => updateAddress(index, { postalCode: event.target.value })}
                    className={inputClass}
                    inputMode="numeric"
                  />
                </label>
                <label className="grid gap-1 text-sm font-bold">
                  Unit
                  <Input
                    value={address.unit}
                    onChange={(event) => updateAddress(index, { unit: event.target.value })}
                    className={inputClass}
                  />
                </label>
              </div>
              <label className="grid gap-1 text-sm font-bold">
                Address notes
                <Input
                  value={address.notes}
                  onChange={(event) => updateAddress(index, { notes: event.target.value })}
                  className={inputClass}
                  placeholder="Gate code, parking notes…"
                />
              </label>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="h-12 rounded-xl font-bold"
            onClick={() => setAddresses((current) => [...current, blankAddress()])}
          >
            <Plus className="size-4" aria-hidden />
            Add address
          </Button>
        </CardContent>
      </Card>

      {error ? (
        <div className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm font-bold text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </div>
      ) : null}

      <Button
        type="button"
        className="h-14 rounded-2xl text-lg font-black"
        disabled={pending}
        onClick={submit}
      >
        {pending ? 'Saving…' : customer ? 'Save customer' : 'Create customer'}
      </Button>
    </div>
  );
}
