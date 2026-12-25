import type { Metadata } from 'next';
import { ChefHat, Clock3, PackageCheck } from 'lucide-react';

import { MetricCard } from '@/components/operations/metric-card';
import { MilestoneNotice } from '@/components/operations/milestone-notice';
import { PageHeader } from '@/components/operations/page-header';
import { KitchenStateBadge, OrderStatusBadge } from '@/components/operations/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DEMO_BUSINESS_DATE, demoOrdersForDate } from '@/domain/demo-data';
import { ready } from '@/domain/operations';

export const metadata: Metadata = { title: 'Kitchen' };

function nextAction(state: 'pending' | 'prepared' | 'packed') {
  if (state === 'pending') return 'Mark prepared';
  if (state === 'prepared') return 'Mark packed';
  return 'Packed';
}

export default function KitchenPage() {
  const orders = demoOrdersForDate(DEMO_BUSINESS_DATE);
  const items = orders.flatMap((order) => order.items);
  const trays = items.filter((item) => item.product === 'tray').length;
  const individuals = items.filter((item) => item.product === 'individual').length;
  const outstanding = items.filter((item) => item.kitchen !== 'packed').length;

  return (
    <>
      <PageHeader
        eyebrow="Kitchen display"
        title="Food instructions stay impossible to miss"
        description="Tablet-friendly cards keep each portion separate. Customization, allergy flags and progress remain visible through preparation, packing and handoff."
      />
      <MilestoneNotice>
        Kitchen state buttons are visual contract examples only and do not mutate data. M2 will
        connect authenticated server transitions, audit, refresh/polling and invalidation.
      </MilestoneNotice>

      <section aria-label="Kitchen totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Party trays" value={trays} detail="$60 default snapshot" />
        <MetricCard label="Individual portions" value={individuals} detail="$15 default snapshot" />
        <MetricCard
          label="Outstanding units"
          value={outstanding}
          detail="Pending or prepared"
          tone={outstanding ? 'warning' : 'success'}
        />
        <MetricCard
          label="Ready orders"
          value={orders.filter((order) => ready(order)).length}
          detail="Every unit packed"
          tone="success"
        />
      </section>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        {orders.map((order) => (
          <Card key={order.id} className="overflow-hidden">
            <CardHeader className="border-b border-border/70">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle>{order.customer}</CardTitle>
                  <CardDescription className="mt-1 flex flex-wrap items-center gap-2">
                    <Clock3 className="size-3.5" aria-hidden />
                    No promised window in fixture · {order.fulfillment}
                  </CardDescription>
                </div>
                <OrderStatusBadge order={order} />
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 p-4 sm:p-5">
              {order.items.map((item, index) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-border bg-background p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-black capitalize">
                        {item.product} <span className="text-muted-foreground">#{index + 1}</span>
                      </h2>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <KitchenStateBadge state={item.kitchen} />
                        {item.proteinOption ? (
                          <Badge variant="secondary">
                            {item.proteinOption.replaceAll('_', ' ')}
                          </Badge>
                        ) : null}
                        {item.allergyFlag ? (
                          <Badge variant="destructive">Allergy instruction</Badge>
                        ) : null}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant={item.kitchen === 'packed' ? 'secondary' : 'default'}
                      disabled
                      className="min-w-36"
                    >
                      {item.kitchen === 'packed' ? (
                        <PackageCheck className="size-4" aria-hidden />
                      ) : null}
                      {nextAction(item.kitchen)}
                    </Button>
                  </div>
                  <p
                    className={
                      item.allergyFlag
                        ? 'mt-4 rounded-xl border-2 border-destructive/35 bg-destructive/10 p-3 text-base font-black tracking-wide text-destructive'
                        : item.note && item.note !== 'Regular'
                          ? 'mt-4 rounded-xl border border-warning/70 bg-warning/45 p-3 text-base font-black text-foreground'
                          : 'mt-4 rounded-xl bg-accent/70 p-3 text-sm font-bold text-muted-foreground'
                    }
                  >
                    {item.note || 'Regular'}
                  </p>
                </article>
              ))}
              <div className="flex items-center gap-2 rounded-xl bg-accent/60 p-3 text-sm leading-6 text-muted-foreground">
                <ChefHat className="size-4 shrink-0 text-primary" aria-hidden />
                Ready is derived only when every physical unit is packed and the order remains open.
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
