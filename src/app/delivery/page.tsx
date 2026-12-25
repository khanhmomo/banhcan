import type { Metadata } from 'next';
import { MapPinned, Navigation, PackageCheck, Phone, Truck } from 'lucide-react';

import { MetricCard } from '@/components/operations/metric-card';
import { MilestoneNotice } from '@/components/operations/milestone-notice';
import { PageHeader } from '@/components/operations/page-header';
import { PaymentStatusBadge } from '@/components/operations/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DEMO_BUSINESS_DATE, demoOrdersForDate } from '@/domain/demo-data';
import { balance, orderTotal, ready } from '@/domain/operations';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = { title: 'Delivery' };

export default function DeliveryPage() {
  const orders = demoOrdersForDate(DEMO_BUSINESS_DATE);
  const eligible = orders.filter((order) => ready(order) && order.fulfillment === 'delivery');
  const dueAtStops = eligible.reduce((sum, order) => sum + balance(order), 0);
  const units = eligible.flatMap((order) => order.items).length;

  return (
    <>
      <PageHeader
        eyebrow="Delivery operations"
        title="One active trip, explicit stops, no silent additions"
        description="The driver interface is mobile-first and designed around large actions, exact handoff items and independent payment confirmation."
      />
      <MilestoneNotice title="Routing is not yet integrated">
        This page does not claim route optimization. M3 introduces a provider abstraction, preview,
        explicitly labeled manual fallback, atomic trip claims and persistent trip state.
      </MilestoneNotice>

      <section aria-label="Delivery metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Ready delivery orders"
          value={eligible.length}
          detail="Pickup excluded"
          tone={eligible.length ? 'success' : 'default'}
        />
        <MetricCard label="Units to load" value={units} detail="Across ready fixture orders" />
        <MetricCard
          label="Expected balance"
          value={formatCents(dueAtStops)}
          detail="Payment is never automatic"
          tone={dueAtStops ? 'warning' : 'success'}
        />
        <MetricCard label="Active trips" value={0} detail="Single active trip per driver" />
      </section>

      <div className="mt-6 grid gap-5 xl:grid-cols-[1fr_1.2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Truck className="size-5 text-primary" aria-hidden />
                Trip start contract
              </CardTitle>
              <CardDescription>
                Provider/network failures must never strand the driver or lose stops.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm leading-6">
              {[
                'Default to all eligible ready delivery orders for the selected Houston business date, with editable selection.',
                'Preview base → stops → base; advisory route only, with warnings when windows cannot be met.',
                'Confirm start with one atomic claim and immutable ordered stop snapshots. New ready orders wait.',
                'If routing fails, the driver can choose an explicitly labeled manual sequence with complete information.',
                'End early requires confirmation and reason; undelivered appropriate stock returns to the ready queue.',
              ].map((item) => (
                <div key={item} className="rounded-xl bg-accent/70 p-3">
                  {item}
                </div>
              ))}
              <Button type="button" size="lg" disabled className="mt-2 w-full">
                Start trip — requires M3 persistent trip service
              </Button>
            </CardContent>
          </Card>

          <Card className="border-warning/60 bg-warning/35">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MapPinned className="size-5" aria-hidden />
                Manual fallback is always labeled
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-6 text-muted-foreground">
              Google routing credentials and quota are not configured. No map preview, ETA, traffic
              or optimization claim is shown in M0. When integrated, server keys remain server-only
              and the private base address is configured by an authenticated admin.
            </CardContent>
          </Card>
        </div>

        <section aria-label="Ready delivery fixture" className="grid gap-4">
          {eligible.map((order, index) => (
            <Card key={order.id} className="overflow-hidden">
              <CardHeader className="border-b border-border/70">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle>
                      Stop candidate {index + 1}: {order.customer}
                    </CardTitle>
                    <CardDescription className="mt-1">{order.address}</CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <PaymentStatusBadge order={order} />
                    <Badge variant="outline">Manual sequence fixture</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="grid gap-4 p-4 sm:p-5">
                <div className="grid gap-3">
                  {order.items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-border bg-background p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="capitalize">{item.product}</strong>
                        <span className="text-sm font-bold">{formatCents(item.unitPrice)}</span>
                      </div>
                      <p
                        className={
                          item.allergyFlag
                            ? 'mt-3 rounded-xl border-2 border-destructive/35 bg-destructive/10 p-3 font-black text-destructive'
                            : 'mt-3 rounded-xl bg-accent/70 p-3 text-sm font-bold text-muted-foreground'
                        }
                      >
                        {item.note || 'Regular'}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-2xl bg-accent/55 p-4 text-sm">
                  <div>
                    <span className="block text-xs font-bold text-muted-foreground">Total</span>
                    <strong>{formatCents(orderTotal(order))}</strong>
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-muted-foreground">Due</span>
                    <strong>{formatCents(balance(order))}</strong>
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-muted-foreground">Items</span>
                    <strong>{order.items.length}</strong>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-3">
                  <Button type="button" variant="outline" disabled>
                    <Phone className="size-4" aria-hidden />
                    Call
                  </Button>
                  <Button type="button" variant="outline" disabled>
                    <Navigation className="size-4" aria-hidden />
                    Navigate
                  </Button>
                  <Button type="button" disabled>
                    <PackageCheck className="size-4" aria-hidden />
                    Confirm delivery
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
          {eligible.length === 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>No ready delivery orders</CardTitle>
                <CardDescription>
                  Ready orders appear here only after every portion is packed.
                </CardDescription>
              </CardHeader>
            </Card>
          ) : null}
        </section>
      </div>
    </>
  );
}
