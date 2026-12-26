'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { vi } from '@/lib/vi';
import { deleteCustomerAction } from '@/server/actions/operations';
import { Button } from '@/components/ui/button';

/**
 * "Xóa khách hàng" — recoverable soft deletion. Orders are unaffected (they
 * carry customer snapshots); the customer simply disappears from search and
 * order creation until restored from the trash.
 */
export function DeleteCustomerPanel({
  customerId,
  orderCount,
}: {
  customerId: string;
  orderCount: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  function confirm() {
    setError('');
    startTransition(async () => {
      const result = await deleteCustomerAction(customerId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push('/customers');
      router.refresh();
    });
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive hover:bg-destructive/10"
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        {vi.customers.deleteCustomer}
      </Button>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] max-w-lg gap-2.5 rounded-md border border-destructive/25 bg-destructive/5 p-3">
      <p className="text-sm font-medium text-foreground">{vi.customers.deleteTitle}</p>
      <p className="text-xs text-muted-foreground">{vi.customers.deleteBody(orderCount)}</p>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={confirm}>
          {vi.customers.confirmDelete}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => setOpen(false)}
        >
          {vi.common.cancel}
        </Button>
      </div>
    </div>
  );
}
