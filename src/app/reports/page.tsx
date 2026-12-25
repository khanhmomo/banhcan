import type { Metadata } from 'next';
import { FileSpreadsheet, Info } from 'lucide-react';

import { MetricCard } from '@/components/operations/metric-card';
import { MilestoneNotice } from '@/components/operations/milestone-notice';
import { PageHeader } from '@/components/operations/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DEMO_BUSINESS_DATE, demoOrders } from '@/domain/demo-data';
import { businessDate, dailyReport, type PaymentMethod } from '@/domain/operations';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = { title: 'Reports' };

const methodLabels: Record<PaymentMethod, string> = {
  cash: 'Cash',
  zelle: 'Zelle',
  venmo: 'Venmo',
  other: 'Other',
};

export default function ReportsPage() {
  const report = dailyReport(demoOrders, DEMO_BUSINESS_DATE);
  const receiptsToday = demoOrders
    .flatMap((order) => order.payments)
    .filter((payment) => businessDate(payment.at) === DEMO_BUSINESS_DATE);
  const methodTotals = receiptsToday.reduce<Record<PaymentMethod, number>>(
    (totals, payment) => ({ ...totals, [payment.method]: totals[payment.method] + payment.amount }),
    { cash: 0, zelle: 0, venmo: 0, other: 0 },
  );

  return (
    <>
      <PageHeader
        eyebrow="Reports"
        title="Booked sales and receipts are never blended"
        description="Order-date performance is separated from actual money received on each Houston business date, including deposits for future orders."
      />
      <MilestoneNotice>
        Figures below are calculated from synthetic fixtures using the tested pure domain report
        function. Persistent reporting, role-restricted CSV export and refund treatment arrive in
        M4.
      </MilestoneNotice>

      <section aria-label="Financial metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Booked sales"
          value={formatCents(report.bookedSales)}
          detail="Orders scheduled this date"
        />
        <MetricCard
          label="Fulfilled sales"
          value={formatCents(report.fulfilledSales)}
          detail="Delivered or picked up"
        />
        <MetricCard
          label="Receipts today"
          value={formatCents(report.receipts)}
          detail="Actual payment receipt date"
          tone="success"
        />
        <MetricCard
          label="Scheduled balance"
          value={formatCents(report.orderDateOutstanding)}
          detail="Outstanding on order date"
          tone={report.orderDateOutstanding ? 'warning' : 'success'}
        />
      </section>

      <div className="mt-6 grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>Receipt-date view · {DEMO_BUSINESS_DATE}</CardTitle>
                <CardDescription>
                  A deposit for tomorrow counts today as a receipt and tomorrow as booked sales.
                </CardDescription>
              </div>
              <Badge variant="outline">America/Chicago</Badge>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3">
            {(Object.keys(methodLabels) as PaymentMethod[]).map((method) => (
              <div
                key={method}
                className="flex min-h-13 items-center justify-between rounded-2xl bg-accent/55 px-4 py-3"
              >
                <span className="font-bold">{methodLabels[method]}</span>
                <strong className="text-lg">{formatCents(methodTotals[method])}</strong>
              </div>
            ))}
            <div className="rounded-2xl border border-border bg-background p-4 text-sm leading-6 text-muted-foreground">
              <div className="flex gap-2 font-bold text-foreground">
                <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                Fixture receipt detail
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-8">
                <li>{formatCents(2500)} Zelle partial receipt for today&apos;s synthetic order.</li>
                <li>
                  {formatCents(1500)} cash deposit received today for a synthetic order scheduled
                  tomorrow.
                </li>
                <li>
                  No refunds exist in the M0 domain model; append-only refund events are specified
                  for M1+.
                </li>
              </ul>
            </div>
          </CardContent>
        </Card>

        <div className="grid content-start gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Order-date quantities</CardTitle>
              <CardDescription>
                Counts are physical portions, not grouped quantities.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-accent/55 p-4">
                <span className="text-xs font-black text-muted-foreground uppercase">
                  Party trays
                </span>
                <strong className="mt-1 block text-3xl">{report.trayCount}</strong>
              </div>
              <div className="rounded-2xl bg-accent/55 p-4">
                <span className="text-xs font-black text-muted-foreground uppercase">
                  Individuals
                </span>
                <strong className="mt-1 block text-3xl">{report.individualCount}</strong>
              </div>
              <div className="rounded-2xl bg-accent/55 p-4">
                <span className="text-xs font-black text-muted-foreground uppercase">
                  Scheduled
                </span>
                <strong className="mt-1 block text-3xl">{report.scheduledOrders}</strong>
              </div>
              <div className="rounded-2xl bg-accent/55 p-4">
                <span className="text-xs font-black text-muted-foreground uppercase">
                  Fulfilled
                </span>
                <strong className="mt-1 block text-3xl">{report.delivered}</strong>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileSpreadsheet className="size-5 text-primary" aria-hidden />
                CSV export boundary
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm leading-6 text-muted-foreground">
              <p>
                Export will neutralize spreadsheet formula injection (=, +, -, @), use
                cents/date-safe formats and remain role restricted. It is intentionally unavailable
                in M0.
              </p>
              <Button type="button" variant="outline" disabled>
                Export CSV — requires M4 reporting service
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
