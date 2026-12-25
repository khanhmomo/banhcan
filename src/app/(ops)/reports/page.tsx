import type { Metadata } from 'next';
import Link from 'next/link';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { DateNav } from '@/components/operations/date-nav';
import { PageHeader } from '@/components/operations/page-header';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { formatBusinessDate, formatDateTime, formatPhone, METHOD_LABELS } from '@/lib/labels';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { dailyReport, listOutstandingOrders, receiptsTrend } from '@/server/services/reports';

export const metadata: Metadata = { title: vi.reports.title };
export const dynamic = 'force-dynamic';

const dayFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'America/Chicago',
  weekday: 'short',
});

function shortDay(date: string) {
  return dayFormatter.format(new Date(`${date}T12:00:00Z`));
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; test?: string }>;
}) {
  await requireSession();
  const params = await searchParams;
  const date = resolveBusinessDateParam(params.date);
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader title={vi.reports.title} />
        <ConfigurationNotice />
      </div>
    );
  }

  const includeTest = params.test === '1';
  const [report, trend, outstanding] = await Promise.all([
    dailyReport(date, { includeTest }),
    receiptsTrend(date, 7, { includeTest }),
    listOutstandingOrders(50, { includeTest }),
  ]);
  const trendMax = Math.max(...trend.map((day) => Math.abs(day.cents)), 1);

  return (
    <div>
      <PageHeader
        title={vi.reports.title}
        actions={
          <>
            <Link
              href={`/reports?date=${date}${includeTest ? '' : '&test=1'}`}
              className={
                includeTest
                  ? 'h-9 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-primary outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring inline-flex items-center'
                  : 'h-9 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring inline-flex items-center'
              }
              aria-pressed={includeTest}
            >
              {vi.reports.includeTest}
            </Link>
            <DateNav />
          </>
        }
      />
      {/* Primary financial figures — explicit definitions and scopes */}
      <div className="mb-4 grid grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5">
          <p className="text-xs text-muted-foreground">
            {vi.reports.bookedSales} · {vi.reports.bookedScope} {formatBusinessDate(date)}
          </p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
            {formatCents(report.bookedCents)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {report.orderCount} {vi.reports.ordersCount}
            {report.canceledCount
              ? ` · ${report.canceledCount} ${vi.reports.canceledCount}`
              : ''} · {report.portions.trays} {vi.reports.traysCount}, {report.portions.individual}{' '}
            {vi.reports.portionsCount}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-xs text-muted-foreground">
            {vi.reports.collected} · {vi.reports.collectedScope} {formatBusinessDate(date)}
          </p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-success tabular-nums">
            {formatCents(report.totalReceiptsCents)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {report.totalRefundsCents
              ? `${vi.reports.refunds} ${formatCents(report.totalRefundsCents)}`
              : vi.reports.noRefunds}{' '}
            · {vi.reports.includesDeposits}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-xs text-muted-foreground">
            {vi.reports.outstanding} · {vi.reports.outstandingScope} {formatBusinessDate(date)}
          </p>
          <p
            className={
              report.outstandingCents
                ? 'mt-1 text-2xl font-semibold tracking-tight text-warning tabular-nums'
                : 'mt-1 text-2xl font-semibold tracking-tight tabular-nums'
            }
          >
            {formatCents(report.outstandingCents)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{vi.reports.outstandingListNote}</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <section className="rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
            {vi.reports.chartTitle}
          </h2>
          <div className="flex h-44 items-end gap-2 px-4 pt-4 pb-2">
            {trend.map((day) => (
              <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                <span className="text-[10px] font-medium text-muted-foreground tabular-nums">
                  {day.cents ? formatCents(day.cents) : ''}
                </span>
                <div
                  className="w-full max-w-10 rounded-sm bg-primary/85"
                  style={{
                    height: `${Math.max((Math.abs(day.cents) / trendMax) * 88, day.cents ? 5 : 2)}px`,
                  }}
                  role="img"
                  aria-label={`${day.date}: ${formatCents(day.cents)}`}
                />
                <span className="text-[10px] text-muted-foreground">
                  {shortDay(day.date)}
                  <span className="ml-1 tabular-nums">{day.date.slice(8)}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
            {vi.reports.methodTitle} — {formatBusinessDate(date)}
          </h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="px-4 py-2 text-left font-medium">{vi.reports.method}</th>
                <th className="px-4 py-2 text-right font-medium">{vi.reports.received}</th>
                <th className="px-4 py-2 text-right font-medium">{vi.reports.refunded}</th>
                <th className="px-4 py-2 text-right font-medium">{vi.reports.net}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(report.receiptsByMethod).map(([method, cents]) => {
                const refunded = report.refundsByMethod[method] ?? 0;
                return (
                  <tr key={method} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-2 font-medium">{METHOD_LABELS[method]}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatCents(cents)}</td>
                    <td className="px-4 py-2 text-right text-muted-foreground tabular-nums">
                      {refunded ? `−${formatCents(refunded)}` : '—'}
                    </td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums">
                      {formatCents(cents - refunded)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className="rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
            {vi.reports.outstandingTitle}{' '}
          </h2>
          {outstanding.length ? (
            <ul className="max-h-80 divide-y divide-border/60 overflow-y-auto">
              {outstanding.map(({ order, balanceCents }) => (
                <li key={order._id.toString()}>
                  <Link
                    href={`/orders/${order._id.toString()}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm outline-none hover:bg-accent/50 focus-visible:bg-accent"
                  >
                    <div className="min-w-0">
                      <span className="block truncate font-medium">
                        {order.customerSnapshot.displayName}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {order.orderNumber} · {formatBusinessDate(order.businessDate)} ·{' '}
                        {formatPhone(order.customerSnapshot.phoneE164)}
                      </span>
                    </div>
                    <span className="shrink-0 font-medium text-warning tabular-nums">
                      {formatCents(balanceCents)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-sm text-muted-foreground">{vi.reports.outstandingEmpty}</p>
          )}
        </section>

        <section className="rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
            {vi.reports.eventsTitle} — {formatBusinessDate(date)}
          </h2>
          {report.events.length ? (
            <ul className="max-h-80 divide-y divide-border/60 overflow-y-auto">
              {report.events.map((event) => (
                <li
                  key={event._id.toString()}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-medium">
                      {event.kind === 'refund' ? vi.reports.refund : vi.reports.receipt} ·{' '}
                      {METHOD_LABELS[event.method]}
                    </span>
                    <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(event.receivedAt.toISOString())}
                    </span>
                    {event.reason ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {event.reason}
                      </span>
                    ) : null}
                  </div>
                  <span
                    className={
                      event.kind === 'refund'
                        ? 'shrink-0 font-medium text-warning tabular-nums'
                        : 'shrink-0 font-medium tabular-nums'
                    }
                  >
                    {event.kind === 'refund' ? '−' : ''}
                    {formatCents(event.cents)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-sm text-muted-foreground">{vi.reports.eventsEmpty}</p>
          )}
        </section>
      </div>
    </div>
  );
}
