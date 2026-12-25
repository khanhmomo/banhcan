import type { Metadata } from 'next';
import { CircleDollarSign, ClipboardList, UserRoundPlus } from 'lucide-react';

import { MetricCard } from '@/components/operations/metric-card';
import { MilestoneNotice } from '@/components/operations/milestone-notice';
import { PageHeader } from '@/components/operations/page-header';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/operations/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DEMO_BUSINESS_DATE, demoOrdersForDate } from '@/domain/demo-data';
import { balance, dailyReport, orderTotal, ready } from '@/domain/operations';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = { title: 'Orders' };

export default function OrdersPage() {
  const orders = demoOrdersForDate(DEMO_BUSINESS_DATE);
  const report = dailyReport(orders, DEMO_BUSINESS_DATE);

  return (
    <>
      <PageHeader
        eyebrow="Order intake"
        title="Orders built around exact portions"
        description="Every physical tray or individual portion is independently trackable, with its own protein choice, instructions, kitchen progress and price snapshot."
      />
      <MilestoneNotice>
        These are synthetic records compiled into the application for layout and domain validation.
        Creating, editing and payment recording are disabled until MongoDB, authentication and
        server authorization are implemented in M1.
      </MilestoneNotice>

      <section aria-label="Order metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Booked sales"
          value={formatCents(report.bookedSales)}
          detail="Order-date view"
        />
        <MetricCard
          label="Scheduled orders"
          value={report.scheduledOrders}
          detail="Excludes canceled orders"
        />
        <MetricCard
          label="Ready orders"
          value={orders.filter((order) => ready(order)).length}
          detail="All portions packed"
          tone="success"
        />
        <MetricCard
          label="Open balance"
          value={formatCents(report.orderDateOutstanding)}
          detail="Scheduled order date"
          tone="warning"
        />
      </section>

      <div className="mt-6 grid gap-5 xl:grid-cols-[0.95fr_1.4fr]">
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserRoundPlus className="size-5 text-primary" aria-hidden />
                Intake contract
              </CardTitle>
              <CardDescription>
                The M1 implementation boundary is explicit rather than hidden behind local fake
                writes.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm leading-6">
              {[
                'Search normalized customer name or phone before creating a duplicate household.',
                'Snapshot customer, phone, address and delivery instructions on every order.',
                'Expand quantities into individual physical units so split customization is never ambiguous.',
                'Validate Houston business date, pickup/delivery requirements and nonzero positive quantities.',
                'Persist price, fee, discount and payment events as integer cents with idempotency keys.',
              ].map((item) => (
                <div key={item} className="flex gap-3 rounded-xl bg-accent/70 p-3">
                  <ClipboardList className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <span>{item}</span>
                </div>
              ))}
              <Button type="button" size="lg" disabled className="mt-2 w-full">
                Create order — requires M1 database + auth
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CircleDollarSign className="size-5 text-primary" aria-hidden />
                Payment independence
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-6 text-muted-foreground">
              Delivery confirmation never implies payment. Balances are calculated only from
              recorded receipt events. The current fixture includes a partial payment and a prepaid
              future order to exercise date separation in reports.
            </CardContent>
          </Card>
        </div>

        <section aria-label="Synthetic orders" className="grid gap-4">
          {orders.map((order) => (
            <Card key={order.id} className="overflow-hidden">
              <CardHeader className="gap-3 border-b border-border/70 bg-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle>{order.customer}</CardTitle>
                    <CardDescription className="mt-1">
                      {order.id} · {order.fulfillment === 'delivery' ? order.address : 'Pickup'}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <OrderStatusBadge order={order} />
                    <PaymentStatusBadge order={order} />
                    <Badge variant="outline">{order.fulfillment}</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-border/70">
                  {order.items.map((item) => (
                    <div
                      key={item.id}
                      className="grid gap-2 p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:p-5"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-base capitalize">{item.product}</strong>
                          {item.proteinOption ? (
                            <Badge variant="secondary">
                              {item.proteinOption.replaceAll('_', ' ')}
                            </Badge>
                          ) : null}
                          {item.allergyFlag ? (
                            <Badge variant="destructive">Allergy instruction</Badge>
                          ) : null}
                        </div>
                        <p
                          className={
                            item.allergyFlag
                              ? 'mt-2 rounded-xl border border-destructive/25 bg-destructive/8 p-3 text-sm font-black text-destructive'
                              : 'mt-2 text-sm text-muted-foreground'
                          }
                        >
                          {item.note || 'Regular'}
                        </p>
                      </div>
                      <div className="text-sm font-black sm:text-right">
                        {formatCents(item.unitPrice)}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2 border-t border-border/70 bg-accent/45 p-4 text-sm sm:p-5">
                  <div>
                    <span className="block text-xs font-bold text-muted-foreground">Total</span>
                    <strong>{formatCents(orderTotal(order))}</strong>
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-muted-foreground">Balance</span>
                    <strong>{formatCents(balance(order))}</strong>
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-muted-foreground">Receipts</span>
                    <strong>{order.payments.length}</strong>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </section>
      </div>
    </>
  );
}
