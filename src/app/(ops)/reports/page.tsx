import type { Metadata } from 'next';

import { ConfigurationNotice } from '@/components/operations/configuration-notice';
import { MetricCard } from '@/components/operations/metric-card';
import { PageHeader } from '@/components/operations/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getServerEnv } from '@/lib/env';
import { formatCents } from '@/lib/money';
import { formatDateTime, METHOD_LABELS } from '@/lib/labels';
import { requireActor } from '@/server/auth/session';
import { resolveBusinessDateParam } from '@/server/business-date';
import { dailyReport } from '@/server/services/reports';

export const metadata: Metadata = { title: 'Reports' };
export const dynamic = 'force-dynamic';

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requireActor(['owner', 'operator']);
  const params = await searchParams;
  const date = resolveBusinessDateParam(params.date);
  if (!getServerEnv().MONGODB_URI) {
    return (
      <div>
        <PageHeader
          eyebrow="Operations reporting"
          title="Reports"
          description="Booked sales and actual receipts."
        />
        <ConfigurationNotice />
      </div>
    );
  }

  const report = await dailyReport(date);

  return (
    <div>
      <PageHeader
        eyebrow="Operations reporting"
        title="Reports"
        description={`Booked sales for ${date} are separate from actual receipts collected on ${date} — deposits for future orders appear on their receipt date.`}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Booked sales"
          value={formatCents(report.bookedCents)}
          detail={`${report.orderCount} orders · ${report.canceledCount} canceled`}
        />
        <MetricCard label="Receipts today" value={formatCents(report.totalReceiptsCents)} />
        <MetricCard
          label="Refunds today"
          value={formatCents(report.totalRefundsCents)}
          tone={report.totalRefundsCents ? 'warning' : 'default'}
        />
        <MetricCard
          label="Outstanding"
          value={formatCents(report.outstandingCents)}
          tone={report.outstandingCents ? 'warning' : 'success'}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardHeader>
            <CardTitle>Receipts by method</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm font-semibold">
            {Object.entries(report.receiptsByMethod).map(([method, cents]) => (
              <div key={method} className="flex justify-between rounded-xl bg-muted/40 px-4 py-3">
                <span>{METHOD_LABELS[method]}</span>
                <span className="font-black">{formatCents(cents)}</span>
              </div>
            ))}
            <div className="mt-2 flex justify-between text-xs font-bold text-muted-foreground">
              <span>
                Portions: {report.portions.trays} trays · {report.portions.individual} individual
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Payment events on {date}</CardTitle>
          </CardHeader>
          <CardContent className="grid max-h-96 gap-2 overflow-y-auto">
            {report.events.map((event) => (
              <div
                key={event._id.toString()}
                className="flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-2.5 text-sm"
              >
                <div>
                  <p className="font-bold">
                    {event.kind === 'refund' ? 'Refund' : METHOD_LABELS[event.method]} ·{' '}
                    {formatDateTime(event.receivedAt.toISOString())}
                  </p>
                  {event.reason ? (
                    <p className="text-xs text-muted-foreground">{event.reason}</p>
                  ) : null}
                </div>
                <span className="font-black">
                  {event.kind === 'refund' ? '−' : ''}
                  {formatCents(event.cents)}
                </span>
              </div>
            ))}
            {!report.events.length ? (
              <p className="text-sm text-muted-foreground">No payment events on this date.</p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
