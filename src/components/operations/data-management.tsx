'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { formatCents } from '@/lib/money';
import { formatBusinessDate, formatDateTime } from '@/lib/labels';
import { vi } from '@/lib/vi';
import {
  cleanupTestOrdersAction,
  exportBackupAction,
  permanentDeleteOrdersAction,
  previewTestCleanupAction,
  restoreOrdersAction,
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
            <div className="grid gap-2 border-b border-destructive/25 bg-destructive/5 px-4 py-3">
              <p className="text-sm font-medium text-foreground">
                {vi.dataManagement.permanentDeleteTitle}
              </p>
              <p className="text-xs text-muted-foreground">
                {vi.dataManagement.permanentDeleteBody}
              </p>
              <label className="grid max-w-xs gap-1 text-xs font-medium text-muted-foreground">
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

function TestCleanupSection() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [totalCents, setTotalCents] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function begin() {
    setError('');
    setOpen(true);
    setCount(null);
    startTransition(async () => {
      try {
        const preview = await previewTestCleanupAction();
        setCount(preview.deletableCount);
        setTotalCents(preview.totalCents);
      } catch {
        setError(vi.common.genericError);
      }
    });
  }

  function confirm() {
    setError('');
    startTransition(async () => {
      const result = await cleanupTestOrdersAction();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      setNotice(vi.dataManagement.testCleanupDone);
      router.refresh();
    });
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
        {vi.dataManagement.testCleanupTitle}
      </h2>
      <div className="grid gap-2.5 px-4 py-3">
        <p className="text-xs text-muted-foreground">{vi.dataManagement.testCleanupBody}</p>
        {notice ? <p className="text-xs text-success">{notice}</p> : null}
        {!open ? (
          <div>
            <Button type="button" size="sm" variant="outline" onClick={begin}>
              {vi.dataManagement.testCleanupAction}
            </Button>
          </div>
        ) : (
          <div className="grid gap-2 rounded-md border border-border bg-muted/30 p-3">
            <p className="text-sm text-foreground">
              {count === null
                ? vi.orders.previewLoading
                : count === 0
                  ? vi.dataManagement.testCleanupEmpty
                  : `${vi.dataManagement.testCleanupPreview(count)} ${vi.orders.bulkPreviewTotal}: ${formatCents(totalCents)}`}
            </p>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={pending || !count}
                onClick={confirm}
              >
                {vi.common.confirm}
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
        )}
      </div>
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
      <div className="grid gap-2.5 px-4 py-3">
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

export function DataManagement({ trashRows }: { trashRows: TrashRow[] }) {
  return (
    <div className="grid max-w-2xl gap-4">
      <TrashSection rows={trashRows} />
      <TestCleanupSection />
      <BackupSection />
    </div>
  );
}
