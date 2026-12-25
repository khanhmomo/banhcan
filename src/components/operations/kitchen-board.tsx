'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import Link from 'next/link';

import { formatPhone, PROTEIN_LABELS } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { setKitchenUnitStateAction } from '@/server/actions/operations';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export type KitchenUnit = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  fulfillment: 'delivery' | 'pickup';
  requestedWindow?: { startLocal: string; endLocal: string };
  itemId: string;
  index: number;
  productName: string;
  proteinOption: string;
  note: string;
  allergyFlag: boolean;
  kitchenState: 'pending' | 'prepared' | 'packed';
};

const NEXT_STATE: Record<string, 'prepared' | 'packed' | undefined> = {
  pending: 'prepared',
  prepared: 'packed',
  packed: undefined,
};

const PREV_STATE: Record<string, 'pending' | 'prepared' | undefined> = {
  pending: undefined,
  prepared: 'pending',
  packed: 'prepared',
};

export function KitchenBoard({ units }: { units: KitchenUnit[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function transition(orderId: string, itemId: string, target: string) {
    startTransition(async () => {
      const result = await setKitchenUnitStateAction(orderId, itemId, target);
      if (result.ok) router.refresh();
    });
  }

  const grouped = new Map<string, KitchenUnit[]>();
  for (const unit of units) {
    grouped.set(unit.orderId, [...(grouped.get(unit.orderId) ?? []), unit]);
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {[...grouped.entries()].map(([orderId, orderUnits]) => {
        const first = orderUnits[0];
        const packed = orderUnits.filter((unit) => unit.kitchenState === 'packed').length;
        return (
          <Card key={orderId}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                <Link
                  href={`/orders/${orderId}`}
                  className="rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {first.orderNumber} · {first.customerName}
                </Link>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="capitalize">
                    {first.fulfillment}
                    {first.requestedWindow
                      ? ` ${first.requestedWindow.startLocal}–${first.requestedWindow.endLocal}`
                      : ''}
                  </Badge>
                  <Badge variant={packed === orderUnits.length ? 'success' : 'warning'}>
                    {packed}/{orderUnits.length} packed
                  </Badge>
                </div>
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                {formatPhone(first.customerPhone)}
              </p>
            </CardHeader>
            <CardContent className="grid gap-3">
              {orderUnits.map((unit) => {
                const next = NEXT_STATE[unit.kitchenState];
                const prev = PREV_STATE[unit.kitchenState];
                return (
                  <div
                    key={unit.itemId}
                    className={cn(
                      'rounded-2xl border p-4',
                      unit.allergyFlag
                        ? 'border-destructive/60 bg-destructive/8'
                        : unit.kitchenState === 'packed'
                          ? 'border-success/50 bg-success/10'
                          : 'border-border',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-black">
                        {unit.index}. {unit.productName}
                      </p>
                      <Badge variant="outline">{PROTEIN_LABELS[unit.proteinOption]}</Badge>
                    </div>
                    {unit.note ? (
                      <p
                        className={cn(
                          'mt-2 text-lg font-black tracking-wide',
                          unit.allergyFlag ? 'text-destructive' : 'text-foreground',
                        )}
                      >
                        {unit.allergyFlag ? 'ALLERGY — ' : ''}
                        {unit.note}
                      </p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {prev ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 rounded-xl px-4 text-sm font-bold"
                          disabled={pending}
                          onClick={() => transition(unit.orderId, unit.itemId, prev)}
                        >
                          Back to {prev}
                        </Button>
                      ) : null}
                      {next ? (
                        <Button
                          type="button"
                          className="h-11 flex-1 rounded-xl px-4 text-sm font-black"
                          disabled={pending}
                          onClick={() => transition(unit.orderId, unit.itemId, next)}
                        >
                          Mark {next}
                        </Button>
                      ) : (
                        <Badge variant="success" className="px-3 py-2 text-sm">
                          Packed
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        );
      })}
      {!units.length ? (
        <Card className="xl:col-span-2">
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Nothing to prepare for this date.
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
