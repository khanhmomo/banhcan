'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { formatCents } from '@/lib/money';
import { vi } from '@/lib/vi';
import { deleteOrdersAction, previewDeleteOrdersAction } from '@/server/actions/operations';
import type { DeletePreview } from '@/server/services/deletion';
import { Button } from '@/components/ui/button';

/**
 * "Xóa đơn hàng" — recoverable soft deletion, separate from cancellation.
 * Shows a financial preview before confirming. Never implies a refund.
 */
export function DeleteOrderPanel({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<DeletePreview | null>(null);
  const [error, setError] = useState('');

  function begin() {
    setError('');
    setOpen(true);
    setPreview(null);
    startTransition(async () => {
      try {
        setPreview(await previewDeleteOrdersAction([orderId]));
      } catch {
        setError(vi.common.genericError);
      }
    });
  }

  function confirm() {
    setError('');
    startTransition(async () => {
      const result = await deleteOrdersAction([orderId]);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push('/orders');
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
        onClick={begin}
      >
        {vi.orders.deleteOrder}
      </Button>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] max-w-lg gap-2.5 rounded-md border border-destructive/25 bg-destructive/5 p-3">
      <p className="text-sm font-medium text-foreground">
        {preview ? vi.orders.bulkDeleteTitle(preview.deletableCount) : vi.orders.deleteConfirmTitle}
      </p>
      <p className="text-xs text-muted-foreground">{vi.orders.deleteConfirmBody}</p>
      {preview ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
          <span>
            {vi.orders.bulkPreviewTotal}: <strong>{formatCents(preview.totalCents)}</strong>
          </span>
          <span>
            {vi.orders.bulkPreviewPaid}: <strong>{formatCents(preview.netPaidCents)}</strong>
          </span>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{vi.orders.previewLoading}</p>
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="destructive"
          disabled={pending || !preview || preview.deletableCount === 0}
          onClick={confirm}
        >
          {vi.orders.deleteConfirmAction}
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
