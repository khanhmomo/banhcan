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

// Compact Vietnamese weekday labels for chart axes: CN, T2 … T7.
const WEEKDAY_LABELS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

function shortDay(date: string) {
  return WEEKDAY_LABELS[new Date(`${date}T12:00:00Z`).getUTCDay()];
}

function KpiCard({
  title,
  value,
  valueClass,
  hint,
}: {
  title: string;
  value: string;
  valueClass?: string;
  hint: string;
}) {
  return (
    <div className="flex h-full flex-col rounded-lg border border-border bg-card px-3.5 py-3">
      <p className="whitespace-nowrap text-xs font-medium text-muted-foreground">{title}</p>
      <p
        className={`mt-1 whitespace-nowrap text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${valueClass ?? ''}`}
      >
        {value}
      </p>
      <p className="mt-auto pt-0.5 text-xs leading-snug text-muted-foreground">{hint}</p>
    </div>
  );
}

function CardHeader({ title, aside }: { title: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {aside}
    </div>
  );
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

  const [report, trend, outstanding] = await Promise.all([
    dailyReport(date),
    receiptsTrend(date, 7),
    listOutstandingOrders(50),
  ]);
  const trendMax = Math.max(...trend.map((day) => Math.abs(day.cents)), 1);
  const trendEmpty = trend.every((day) => day.cents === 0);
  const productTotalCents = report.productBreakdown.reduce(
    (sum, entry) => sum + entry.salesCents,
    0,
  );
  const outstandingTotalCents = outstanding.reduce((sum, row) => sum + row.balanceCents, 0);

  return (
    <div>
      <PageHeader title={vi.reports.title} actions={<DateNav />} />

      {/* KPI row — responsive column count tracks the real content width
          (desktop sidebar included): five across only on wide viewports so
          resized PWA windows never crush the values. */}
      <div className="mb-4 grid grid-cols-2 items-stretch gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
        <KpiCard
          title="Doanh thu"
          value={formatCents(report.bookedCents)}
          hint={`${report.orderCount} ${vi.reports.ordersCount}${
            report.canceledCount ? ` · ${report.canceledCount} ${vi.reports.canceledCount}` : ''
          }`}
        />
        <KpiCard
          title="Đã thu"
          value={formatCents(report.totalReceiptsCents)}
          valueClass="text-success"
          hint={`${
            report.totalRefundsCents
              ? `${vi.reports.refunds} ${formatCents(report.totalRefundsCents)}`
              : vi.reports.noRefunds
          } · gồm cọc ngày khác`}
        />
        <KpiCard
          title="Còn phải thu"
          value={formatCents(report.outstandingCents)}
          valueClass={report.outstandingCents ? 'text-warning' : undefined}
          hint="đơn ngày này — mọi ngày bên dưới"
        />
        <KpiCard
          title="Tiền tip"
          value={formatCents(report.totalTipsCents)}
          valueClass={report.totalTipsCents ? 'text-amber-700' : undefined}
          hint={`TM ${formatCents(report.tipsByMethod.cash ?? 0)} · Zelle ${formatCents(report.tipsByMethod.zelle ?? 0)}`}
        />
        <KpiCard
          title="Tổng tiền thực nhận"
          value={formatCents(report.totalFundsCents)}
          valueClass="text-primary"
          hint="tiền hàng đã thu + tip"
        />
      </div>

      {/* Two independent vertical columns — each stacks at natural card
          height, so no row ever inherits the height of its tallest card. */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
        {/* Left column: trend chart, product sales, transaction history */}
        <div className="flex min-w-0 flex-col gap-4">
          <section className="min-w-0 rounded-lg border border-border bg-card">
            <CardHeader title={vi.reports.chartTitle} />
            {trendEmpty ? (
              <p className="px-4 py-5 text-center text-sm text-muted-foreground">
                Chưa có khoản thu nào trong 7 ngày qua.
              </p>
            ) : (
              <div className="flex h-32 items-end gap-1.5 px-4 pt-2 pb-1.5 sm:gap-2">
                {trend.map((day) => (
                  <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                    <span className="whitespace-nowrap text-[10px] font-medium text-muted-foreground tabular-nums">
                      {day.cents ? formatCents(day.cents) : ''}
                    </span>
                    <div
                      className="w-full max-w-10 rounded-sm bg-primary/85"
                      style={{
                        height: `${Math.max((Math.abs(day.cents) / trendMax) * 72, day.cents ? 5 : 2)}px`,
                      }}
                      role="img"
                      aria-label={`${day.date}: ${formatCents(day.cents)}`}
                    />
                    <span className="whitespace-nowrap text-[10px] text-muted-foreground">
                      {shortDay(day.date)}
                      <span className="ml-0.5 tabular-nums">{day.date.slice(8)}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="min-w-0 rounded-lg border border-border bg-card">
            <CardHeader title="Sản phẩm bán ra" />
            {report.productBreakdown.length ? (
              <div>
                <ul className="divide-y divide-border/60">
                  {report.productBreakdown.map((entry, index) => (
                    <li
                      key={`${entry.name}-${index}`}
                      className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="block truncate">
                          <span className="font-medium tabular-nums">
                            {entry.promotionalQuantity ? entry.fulfilledQuantity : entry.paidQuantity}×
                          </span>{' '}
                          {entry.name}
                        </span>
                        {entry.promotionalQuantity ? (
                          <span className="block text-xs text-muted-foreground tabular-nums">
                            {entry.paidQuantity} {vi.productQuantities.paidShort} ·{' '}
                            {entry.promotionalQuantity} {vi.productQuantities.freeShort} ·{' '}
                            {entry.fulfilledQuantity} {vi.productQuantities.fulfilledShort}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 whitespace-nowrap font-medium tabular-nums">
                        {formatCents(entry.salesCents)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-sm font-semibold">
                  <span>Tổng cộng</span>
                  <span className="whitespace-nowrap tabular-nums">
                    {formatCents(productTotalCents)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="px-4 py-5 text-sm text-muted-foreground">Chưa có sản phẩm nào.</p>
            )}
          </section>

          <section className="min-w-0 rounded-lg border border-border bg-card">
            <CardHeader title={vi.reports.eventsTitle} />
            {report.events.length ? (
              <ul className="max-h-96 divide-y divide-border/60 overflow-y-auto">
                {report.events.map((event) => (
                  <li
                    key={event._id.toString()}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <span className="font-medium">
                        {event.kind === 'refund'
                          ? vi.reports.refund
                          : event.kind === 'tip'
                            ? 'Tip'
                            : event.kind === 'tip_reversal'
                              ? 'Sửa tip'
                              : vi.reports.receipt}{' '}
                        · {METHOD_LABELS[event.method]}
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
                        event.kind === 'refund' || event.kind === 'tip_reversal'
                          ? 'shrink-0 whitespace-nowrap font-medium text-warning tabular-nums'
                          : event.kind === 'tip'
                            ? 'shrink-0 whitespace-nowrap font-medium text-amber-700 tabular-nums'
                            : 'shrink-0 whitespace-nowrap font-medium tabular-nums'
                      }
                    >
                      {event.kind === 'refund' || event.kind === 'tip_reversal' ? '−' : ''}
                      {formatCents(event.cents)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-5 text-sm text-muted-foreground">{vi.reports.eventsEmpty}</p>
            )}
          </section>
        </div>

        {/* Right column: method reconciliation, outstanding payments */}
        <div className="flex min-w-0 flex-col gap-4">
          <section className="min-w-0 rounded-lg border border-border bg-card">
            <CardHeader title={vi.reports.methodTitle} />
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-border text-[11px] text-muted-foreground sm:text-xs">
                  <th className="px-2 py-2 text-left font-medium sm:px-4">{vi.reports.method}</th>
                  <th className="px-1.5 py-2 text-right font-medium sm:px-4">Tiền hàng</th>
                  <th className="px-1.5 py-2 text-right font-medium sm:px-4">Tip</th>
                  <th className="px-1.5 py-2 text-right font-medium sm:px-4">{vi.reports.refunded}</th>
                  <th className="px-2 py-2 text-right font-medium sm:px-4">Tổng nhận</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    'cash',
                    'zelle',
                    ...(Object.keys(report.receiptsByMethod).filter(
                      (method) =>
                        !['cash', 'zelle'].includes(method) &&
                        ((report.receiptsByMethod[method] ?? 0) !== 0 ||
                          (report.tipsByMethod[method] ?? 0) !== 0 ||
                          (report.refundsByMethod[method] ?? 0) !== 0),
                    ) as Array<'cash' | 'zelle' | 'venmo' | 'other'>),
                  ] as Array<'cash' | 'zelle' | 'venmo' | 'other'>
                )
                  .map((method) => {
                    const cents = report.receiptsByMethod[method] ?? 0;
                    const tips = report.tipsByMethod[method] ?? 0;
                    const refunded = report.refundsByMethod[method] ?? 0;
                    return (
                      <tr key={method} className="border-b border-border/60 last:border-0">
                        <td className="whitespace-nowrap px-2 py-2 font-medium sm:px-4">
                          {METHOD_LABELS[method]}
                        </td>
                        <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums sm:px-4">
                          {formatCents(cents)}
                        </td>
                        <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums text-amber-700 sm:px-4">
                          {tips ? formatCents(tips) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-1.5 py-2 text-right text-muted-foreground tabular-nums sm:px-4">
                          {refunded ? `−${formatCents(refunded)}` : '—'}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-medium tabular-nums sm:px-4">
                          {formatCents(cents + tips - refunded)}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </section>

          <section className="min-w-0 rounded-lg border border-border bg-card">
            <CardHeader
              title={
                <>
                  Còn phải thu{' '}
                  <span className="text-xs font-normal text-muted-foreground">· mọi ngày</span>
                </>
              }
              aside={
                <Link
                  href="/receivables"
                  className="shrink-0 whitespace-nowrap text-xs font-medium text-primary underline"
                >
                  Chưa thu tiền →
                </Link>
              }
            />
            {outstanding.length ? (
              <div>
                <ul className="max-h-96 divide-y divide-border/60 overflow-y-auto">
                  {outstanding.map(({ order, balanceCents }) => (
                    <li key={order._id.toString()}>
                      <Link
                        href={`/orders/${order._id.toString()}`}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 outline-none hover:bg-accent/50 focus-visible:bg-accent"
                      >
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {order.customerSnapshot.displayName}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground tabular-nums">
                            {order.orderNumber} · {formatBusinessDate(order.businessDate)} ·{' '}
                            {formatPhone(order.customerSnapshot.phoneE164)}
                          </span>
                        </div>
                        <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-warning tabular-nums">
                          {formatCents(balanceCents)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-sm font-semibold">
                  <span>Tổng còn phải thu</span>
                  <span className="whitespace-nowrap text-warning tabular-nums">
                    {formatCents(outstandingTotalCents)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="px-4 py-5 text-sm text-muted-foreground">{vi.reports.outstandingEmpty}</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
