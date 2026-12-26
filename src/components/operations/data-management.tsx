'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { formatCents } from '@/lib/money';
import { formatBusinessDate, formatDateTime } from '@/lib/labels';
import { vi } from '@/lib/vi';
import {
  exportBackupAction,
  permanentDeleteCustomerAction,
  permanentDeleteOrdersAction,
  permanentDeleteTripsAction,
  restoreCustomerAction,
  restoreOrdersAction,
  restoreTripsAction,
} from '@/server/actions/operations';
import { Button } from '@/components/ui/button';

export type TrashRow = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  businessDate: string;
  totalCents: number;
  netPaidCents: number;
  deletedAt: string;
};

export type CustomerTrashRow = {
  customerId: string;
  displayName: string;
  phone: string;
  deletedAt: string;
};

export type TripTrashRow = {
  tripId: string;
  tripNumber: string;
  businessDate: string;
  status: string;
  stopCount: number;
  deliveredCount: number;
  deletedAt: string;
};

function TrashSection({ rows }: { rows: TrashRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [permanentOpen, setPermanentOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const phrase = vi.dataManagement.permanentDeletePhrase;

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function restore(ids: string[]) {
    setError('');
    setNotice('');
    startTransition(async () => {
      const result = await restoreOrdersAction(ids);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSelected(new Set());
      setNotice(vi.dataManagement.restored);
      router.refresh();
    });
  }

  function permanentDelete() {
    setError('');
    startTransition(async () => {
      const result = await permanentDeleteOrdersAction([...selected]);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSelected(new Set());
      setPermanentOpen(false);
      setConfirmText('');
      setNotice(vi.dataManagement.permanentDeleted);
      router.refresh();
    });
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
        {vi.dataManagement.trashTitle}
      </h2>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">{vi.dataManagement.trashEmpty}</p>
      ) : (
        <div>
          {selected.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
              <span className="text-xs font-medium text-foreground">
                {vi.orders.selectedCount(selected.size)}
              </span>
              <div className="flex gap-1.5 sm:ml-auto">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => restore([...selected])}
                >
                  {vi.dataManagement.restoreSelected}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={pending}
                  onClick={() => {
                    setPermanentOpen(true);
                    setConfirmText('');
                  }}
                >
                  {vi.dataManagement.permanentDelete}
                </Button>
              </div>
            </div>
          ) : null}

          {permanentOpen ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2 border-b border-destructive/25 bg-destructive/5 px-4 py-3">
              <p className="text-sm font-medium text-foreground">
                {vi.dataManagement.permanentDeleteTitle}
              </p>
              <p className="text-xs text-muted-foreground">
                {vi.dataManagement.permanentDeleteBody}
              </p>
              <label className="grid grid-cols-[minmax(0,1fr)] max-w-xs gap-1 text-xs font-medium text-muted-foreground">
                {vi.dataManagement.permanentDeleteTypeHint(phrase)}
                <input
                  value={confirmText}
                  onChange={(event) => setConfirmText(event.target.value)}
                  aria-label={vi.dataManagement.permanentDeletePhrase}
                  className="h-9 rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                  autoComplete="off"
                />
              </label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={pending || confirmText.trim().toUpperCase() !== phrase}
                  onClick={permanentDelete}
                >
                  {vi.dataManagement.permanentDelete}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setPermanentOpen(false)}
                >
                  {vi.common.cancel}
                </Button>
              </div>
            </div>
          ) : null}

          <ul className="divide-y divide-border/60">
            {rows.map((row) => (
              <li key={row.orderId} className="flex items-center gap-3 px-4 py-2.5">
                <input
                  type="checkbox"
                  checked={selected.has(row.orderId)}
                  onChange={() => toggle(row.orderId)}
                  aria-label={`${vi.orders.selectAll} ${row.orderNumber}`}
                  className="size-4 shrink-0 accent-primary"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="truncate text-sm font-medium text-foreground">
                      {row.customerName}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {row.orderNumber}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {formatBusinessDate(row.businessDate)} · {formatCents(row.totalCents)} ·{' '}
                    {vi.dataManagement.trashColumns.paid} {formatCents(row.netPaidCents)} ·{' '}
                    {vi.dataManagement.trashColumns.deletedAt} {formatDateTime(row.deletedAt)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => restore([row.orderId])}
                  className="shrink-0"
                >
                  {vi.dataManagement.restore}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error ? <p className="px-4 pb-3 text-xs text-destructive">{error}</p> : null}
      {notice ? <p className="px-4 pb-3 text-xs text-success">{notice}</p> : null}
    </section>
  );
}

function TripTrashSection({ rows }: { rows: TripTrashRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [permanentOpen, setPermanentOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const phrase = vi.dataManagement.permanentDeletePhrase;

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function restore(ids: string[]) {
    setError('');
    setNotice('');
    startTransition(async () => {
      const result = await restoreTripsAction(ids);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSelected(new Set());
      setNotice(vi.dataManagement.restored);
      router.refresh();
    });
  }

  function permanentDelete() {
    setError('');
    startTransition(async () => {
      const result = await permanentDeleteTripsAction([...selected]);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSelected(new Set());
      setPermanentOpen(false);
      setConfirmText('');
      setNotice(vi.dataManagement.permanentDeleted);
      router.refresh();
    });
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
        {vi.dataManagement.tripTrashTitle}
      </h2>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">
          {vi.dataManagement.tripTrashEmpty}
        </p>
      ) : (
        <div>
          {selected.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
              <span className="text-xs font-medium text-foreground">
                {vi.orders.selectedCount(selected.size)}
              </span>
              <div className="flex gap-1.5 sm:ml-auto">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => restore([...selected])}
                >
                  {vi.dataManagement.restoreSelected}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={pending}
                  onClick={() => {
                    setPermanentOpen(true);
                    setConfirmText('');
                  }}
                >
                  {vi.dataManagement.permanentDelete}
                </Button>
              </div>
            </div>
          ) : null}

          {permanentOpen ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2 border-b border-destructive/25 bg-destructive/5 px-4 py-3">
              <p className="text-sm font-medium text-foreground">
                {vi.dataManagement.permanentDeleteTripTitle}
              </p>
              <p className="text-xs text-muted-foreground">
                {vi.dataManagement.permanentDeleteTripBody}
              </p>
              <label className="grid grid-cols-[minmax(0,1fr)] max-w-xs gap-1 text-xs font-medium text-muted-foreground">
                {vi.dataManagement.permanentDeleteTypeHint(phrase)}
                <input
                  value={confirmText}
                  onChange={(event) => setConfirmText(event.target.value)}
                  aria-label={vi.dataManagement.permanentDeletePhrase}
                  className="h-9 rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                  autoComplete="off"
                />
              </label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={pending || confirmText.trim().toUpperCase() !== phrase}
                  onClick={permanentDelete}
                >
                  {vi.dataManagement.permanentDelete}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setPermanentOpen(false)}
                >
                  {vi.common.cancel}
                </Button>
              </div>
            </div>
          ) : null}

          <ul className="divide-y divide-border/60">
            {rows.map((row) => (
              <li key={row.tripId} className="flex items-center gap-3 px-4 py-2.5">
                <input
                  type="checkbox"
                  checked={selected.has(row.tripId)}
                  onChange={() => toggle(row.tripId)}
                  aria-label={`${vi.orders.selectAll} ${row.tripNumber}`}
                  className="size-4 shrink-0 accent-primary"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-medium text-foreground">{row.tripNumber}</span>
                    <span className="text-xs text-muted-foreground">
                      {row.status === 'canceled' ? vi.trips.canceledBadge : vi.trips.closedBadge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {formatBusinessDate(row.businessDate)} · {row.stopCount}{' '}
                    {vi.trips.ordersInTrip.toLowerCase()} · {row.deliveredCount}{' '}
                    {vi.trips.deliveredCount.toLowerCase()} ·{' '}
                    {vi.dataManagement.trashColumns.deletedAt} {formatDateTime(row.deletedAt)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => restore([row.tripId])}
                  className="shrink-0"
                >
                  {vi.dataManagement.restore}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error ? <p className="px-4 pb-3 text-xs text-destructive">{error}</p> : null}
      {notice ? <p className="px-4 pb-3 text-xs text-success">{notice}</p> : null}
    </section>
  );
}

function CustomerTrashSection({ rows }: { rows: CustomerTrashRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');

  const phrase = vi.dataManagement.permanentDeletePhrase;

  function restore(customerId: string) {
    setError('');
    setNotice('');
    startTransition(async () => {
      const result = await restoreCustomerAction(customerId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setNotice(vi.dataManagement.restored);
      router.refresh();
    });
  }

  function permanentDelete(customerId: string) {
    setError('');
    startTransition(async () => {
      const result = await permanentDeleteCustomerAction(customerId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setConfirmingId(null);
      setConfirmText('');
      setNotice(vi.dataManagement.permanentDeleted);
      router.refresh();
    });
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
        {vi.dataManagement.customerTrashTitle}
      </h2>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">
          {vi.dataManagement.customerTrashEmpty}
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {rows.map((row) => (
            <li key={row.customerId} className="px-4 py-2.5">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {row.displayName}
                    <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
                      {row.phone}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {vi.dataManagement.trashColumns.deletedAt} {formatDateTime(row.deletedAt)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => restore(row.customerId)}
                  className="shrink-0"
                >
                  {vi.dataManagement.restore}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={pending}
                  onClick={() => {
                    setConfirmingId(confirmingId === row.customerId ? null : row.customerId);
                    setConfirmText('');
                  }}
                  className="shrink-0"
                >
                  {vi.dataManagement.permanentDelete}
                </Button>
              </div>
              {confirmingId === row.customerId ? (
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 rounded-md border border-destructive/25 bg-destructive/5 p-3">
                  <p className="text-sm font-medium text-foreground">
                    {vi.dataManagement.permanentDeleteCustomerTitle}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {vi.dataManagement.permanentDeleteCustomerBody}
                  </p>
                  <label className="grid grid-cols-[minmax(0,1fr)] max-w-xs gap-1 text-xs font-medium text-muted-foreground">
                    {vi.dataManagement.permanentDeleteTypeHint(phrase)}
                    <input
                      value={confirmText}
                      onChange={(event) => setConfirmText(event.target.value)}
                      aria-label={vi.dataManagement.permanentDeletePhrase}
                      className="h-9 rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                      autoComplete="off"
                    />
                  </label>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={pending || confirmText.trim().toUpperCase() !== phrase}
                      onClick={() => permanentDelete(row.customerId)}
                    >
                      {vi.dataManagement.permanentDelete}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => setConfirmingId(null)}
                    >
                      {vi.common.cancel}
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error ? <p className="px-4 pb-3 text-xs text-destructive">{error}</p> : null}
      {notice ? <p className="px-4 pb-3 text-xs text-success">{notice}</p> : null}
    </section>
  );
}

function BackupSection() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');

  function download() {
    setError('');
    startTransition(async () => {
      try {
        const json = await exportBackupAction();
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '');
        anchor.href = url;
        anchor.download = `banhcan-backup-${stamp}.json`;
        anchor.click();
        URL.revokeObjectURL(url);
      } catch {
        setError(vi.common.genericError);
      }
    });
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
        {vi.dataManagement.backupTitle}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 px-4 py-3">
        <p className="text-xs text-muted-foreground">{vi.dataManagement.backupBody}</p>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
        <div>
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={download}>
            {pending ? vi.dataManagement.backupPreparing : vi.dataManagement.backupAction}
          </Button>
        </div>
      </div>
    </section>
  );
}

export function DataManagement({
  trashRows,
  tripTrashRows,
  customerTrashRows,
}: {
  trashRows: TrashRow[];
  tripTrashRows: TripTrashRow[];
  customerTrashRows: CustomerTrashRow[];
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] max-w-2xl gap-4">
      <TrashSection rows={trashRows} />
      <TripTrashSection rows={tripTrashRows} />
      <CustomerTrashSection rows={customerTrashRows} />
      <BackupSection />
    </div>
  );
}
