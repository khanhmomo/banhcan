'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Plus, Trash2, TriangleAlert } from 'lucide-react';

import { formatCents } from '@/lib/money';
import { formatPhone, PROTEIN_LABELS } from '@/lib/labels';
import { cn } from '@/lib/utils';
import {
  createCustomerAction,
  createOrderAction,
  searchCustomersAction,
  updateOrderAction,
} from '@/server/actions/operations';
import type { CustomerDto, OrderDto, ProductDto } from '@/server/dto';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type ItemDraft = {
  key: string;
  itemId?: string;
  productSku: 'TRAY' | 'INDIVIDUAL';
  proteinOption: 'regular' | 'beef_only' | 'no_shrimp' | 'custom';
  note: string;
  allergyFlag: boolean;
};

type AddressDraft = {
  label: string;
  line1: string;
  unit: string;
  city: string;
  state: string;
  postalCode: string;
  notes: string;
};

const emptyAddress: AddressDraft = {
  label: 'Home',
  line1: '',
  unit: '',
  city: '',
  state: 'TX',
  postalCode: '',
  notes: '',
};

function dollarsToCents(value: string) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

function centsToDollars(cents: number) {
  return cents ? (cents / 100).toFixed(2) : '';
}

const selectClass =
  'flex h-12 w-full rounded-xl border border-input bg-background px-3 text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring';

const inputClass = 'h-12 rounded-xl bg-background text-base';

export function OrderForm({
  mode,
  products,
  businessDate,
  initialCustomers,
  order,
  initialCustomer,
}: {
  mode: 'create' | 'edit';
  products: ProductDto[];
  businessDate: string;
  initialCustomers: CustomerDto[];
  order?: OrderDto;
  initialCustomer?: CustomerDto;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const idempotencyKey = useRef(crypto.randomUUID());
  const [error, setError] = useState('');

  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<CustomerDto[]>([]);
  const [customer, setCustomer] = useState<CustomerDto | null>(initialCustomer ?? null);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const [fulfillment, setFulfillment] = useState<'delivery' | 'pickup'>(
    order?.fulfillment ?? 'delivery',
  );
  const [savedAddressId, setSavedAddressId] = useState('');
  const [addressMode, setAddressMode] = useState<'saved' | 'new'>(
    order?.address ? 'new' : 'saved',
  );
  const [address, setAddress] = useState<AddressDraft>(
    order?.address
      ? { ...order.address }
      : initialCustomer?.savedAddresses[0]
        ? { ...initialCustomer.savedAddresses[0] }
        : emptyAddress,
  );
  const [windowStart, setWindowStart] = useState(order?.requestedWindow?.startLocal ?? '');
  const [windowEnd, setWindowEnd] = useState(order?.requestedWindow?.endLocal ?? '');
  const [deliveryInstructions, setDeliveryInstructions] = useState(
    order?.deliveryInstructions ?? '',
  );
  const [customerNotes, setCustomerNotes] = useState(order?.customerNotes ?? '');

  const [items, setItems] = useState<ItemDraft[]>(
    order?.items.map((item) => ({
      key: item.itemId,
      itemId: item.itemId,
      productSku: item.productSku,
      proteinOption: item.proteinOption,
      note: item.note,
      allergyFlag: item.allergyFlag,
    })) ?? [],
  );
  const [fee, setFee] = useState(centsToDollars(order?.feeCents ?? 0));
  const [discount, setDiscount] = useState(centsToDollars(order?.discountCents ?? 0));

  const [depositEnabled, setDepositEnabled] = useState(false);
  const [depositAmount, setDepositAmount] = useState('');
  const [depositMethod, setDepositMethod] = useState<'cash' | 'zelle' | 'venmo' | 'other'>(
    'cash',
  );

  useEffect(() => {
    if (!search.trim()) return;
    const handle = setTimeout(() => {
      void searchCustomersAction(search).then(setResults);
    }, 200);
    return () => clearTimeout(handle);
  }, [search]);
  const displayedCustomers = search.trim() ? results : initialCustomers;

  function priceFor(sku: 'TRAY' | 'INDIVIDUAL') {
    return products.find((product) => product.sku === sku)?.priceCents ?? 0;
  }

  const subtotal = items.reduce((sum, item) => sum + priceFor(item.productSku), 0);
  const total = Math.max(subtotal + dollarsToCents(fee) - dollarsToCents(discount), 0);

  function addItem(productSku: 'TRAY' | 'INDIVIDUAL') {
    setItems((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        productSku,
        proteinOption: 'regular',
        note: '',
        allergyFlag: false,
      },
    ]);
  }

  function updateItem(key: string, patch: Partial<ItemDraft>) {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  }

  function selectCustomer(next: CustomerDto) {
    setCustomer(next);
    if (next.savedAddresses.length) {
      setAddressMode('saved');
      setSavedAddressId(next.savedAddresses[0].id);
      setAddress({ ...next.savedAddresses[0] });
    } else {
      setAddressMode('new');
    }
  }

  async function submit() {
    setError('');
    startTransition(async () => {
      let customerId = customer?.id ?? '';
      if (mode === 'create' && customerMode === 'new') {
        const deliveryAddress =
          fulfillment === 'delivery' && address.line1.trim()
            ? [
                {
                  ...address,
                  label: address.label || 'Home',
                  id: '',
                },
              ]
            : [];
        const created = await createCustomerAction({
          displayName: newName,
          phone: newPhone,
          savedAddresses: deliveryAddress,
        });
        if (!created.ok || !created.id) {
          setError(created.ok ? 'Customer could not be created' : created.error);
          return;
        }
        customerId = created.id;
      }
      if (!customerId) {
        setError('Select or create a customer first');
        return;
      }
      if (!items.length) {
        setError('Add at least one portion');
        return;
      }

      const payload: Record<string, unknown> = {
        customerId,
        businessDate: order?.businessDate ?? businessDate,
        fulfillment,
        requestedWindowStart: windowStart || undefined,
        requestedWindowEnd: windowEnd || undefined,
        deliveryInstructions,
        customerNotes,
        items: items.map((item) => ({
          itemId: item.itemId,
          productSku: item.productSku,
          proteinOption: item.proteinOption,
          note: item.note,
          allergyFlag: item.allergyFlag,
        })),
        feeCents: dollarsToCents(fee),
        discountCents: dollarsToCents(discount),
      };
      if (fulfillment === 'delivery') {
        if (addressMode === 'saved' && savedAddressId) {
          payload.savedAddressId = savedAddressId;
        } else {
          payload.address = { ...address, label: address.label || 'Home' };
        }
      }

      let result;
      if (mode === 'create') {
        payload.creationIdempotencyKey = idempotencyKey.current;
        if (depositEnabled && dollarsToCents(depositAmount) > 0) {
          payload.deposit = {
            amountCents: dollarsToCents(depositAmount),
            method: depositMethod,
            idempotencyKey: `${idempotencyKey.current}-deposit`,
            note: 'Deposit at order entry',
          };
        }
        result = await createOrderAction(payload);
      } else if (order) {
        payload.expectedVersion = order.version;
        result = await updateOrderAction(order.id, payload);
      } else {
        return;
      }

      if (!result.ok) {
        setError(result.error);
        return;
      }
      idempotencyKey.current = crypto.randomUUID();
      router.push(`/orders/${result.id}`);
      router.refresh();
    });
  }

  const canPickSaved = customer && customer.savedAddresses.length > 0;

  return (
    <div className="grid gap-5 pb-10 lg:grid-cols-[1fr_360px] lg:items-start">
      <div className="grid min-w-0 gap-5">
        {mode === 'create' ? (
          <Card>
            <CardHeader>
              <CardTitle>Customer</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid grid-cols-2 gap-2">
                {(['existing', 'new'] as const).map((nextMode) => (
                  <Button
                    key={nextMode}
                    type="button"
                    variant={customerMode === nextMode ? 'default' : 'outline'}
                    className="h-12 rounded-xl font-bold"
                    onClick={() => setCustomerMode(nextMode)}
                  >
                    {nextMode === 'existing' ? 'Existing customer' : 'New customer'}
                  </Button>
                ))}
              </div>
              {customerMode === 'existing' ? (
                <div className="grid gap-3">
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search name or phone"
                    aria-label="Search customers"
                    className={inputClass}
                  />
                  {customer ? (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
                      <div className="min-w-0">
                        <p className="truncate font-black">{customer.displayName}</p>
                        <p className="text-sm text-muted-foreground">
                          {formatPhone(customer.phoneE164)}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-10 rounded-xl"
                        onClick={() => setCustomer(null)}
                      >
                        Change
                      </Button>
                    </div>
                  ) : (
                    <div className="grid max-h-64 gap-2 overflow-y-auto">
                      {displayedCustomers.map((result) => (
                        <button
                          key={result.id}
                          type="button"
                          onClick={() => selectCustomer(result)}
                          className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-bold">{result.displayName}</span>
                            <span className="block text-sm text-muted-foreground">
                              {formatPhone(result.phoneE164)}
                            </span>
                          </span>
                        </button>
                      ))}
                      {!displayedCustomers.length ? (
                        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                          No matching customers. Switch to “New customer”.
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm font-bold">
                    Name
                    <Input
                      value={newName}
                      onChange={(event) => setNewName(event.target.value)}
                      className={inputClass}
                      autoComplete="off"
                    />
                  </label>
                  <label className="grid gap-1 text-sm font-bold">
                    Phone
                    <Input
                      value={newPhone}
                      onChange={(event) => setNewPhone(event.target.value)}
                      className={inputClass}
                      inputMode="tel"
                      autoComplete="off"
                      placeholder="(713) 555-0100"
                    />
                  </label>
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex items-center justify-between gap-3 p-5">
              <div>
                <p className="text-xs font-black tracking-wide text-muted-foreground uppercase">
                  Customer
                </p>
                <p className="mt-1 text-lg font-black">{order?.customerName}</p>
                <p className="text-sm text-muted-foreground">
                  {formatPhone(order?.customerPhone ?? '')}
                </p>
              </div>
              <Badge variant="secondary">{order?.orderNumber}</Badge>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Fulfillment</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid grid-cols-2 gap-2">
              {(['delivery', 'pickup'] as const).map((next) => (
                <Button
                  key={next}
                  type="button"
                  variant={fulfillment === next ? 'default' : 'outline'}
                  className="h-12 rounded-xl font-bold capitalize"
                  onClick={() => setFulfillment(next)}
                >
                  {next}
                </Button>
              ))}
            </div>
            {fulfillment === 'delivery' ? (
              <div className="grid gap-3">
                {canPickSaved ? (
                  <div className="grid gap-2">
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant={addressMode === 'saved' ? 'default' : 'outline'}
                        className="h-11 rounded-xl font-bold"
                        onClick={() => setAddressMode('saved')}
                      >
                        Saved address
                      </Button>
                      <Button
                        type="button"
                        variant={addressMode === 'new' ? 'default' : 'outline'}
                        className="h-11 rounded-xl font-bold"
                        onClick={() => setAddressMode('new')}
                      >
                        New address
                      </Button>
                    </div>
                    {addressMode === 'saved' ? (
                      <div className="grid gap-2">
                        {customer?.savedAddresses.map((saved) => (
                          <button
                            key={saved.id}
                            type="button"
                            onClick={() => setSavedAddressId(saved.id)}
                            className={cn(
                              'min-h-14 rounded-xl border px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              savedAddressId === saved.id
                                ? 'border-primary bg-primary/5'
                                : 'border-border bg-background',
                            )}
                          >
                            <span className="block text-sm font-bold">{saved.label}</span>
                            <span className="block text-sm text-muted-foreground">
                              {saved.line1}
                              {saved.unit ? ` ${saved.unit}` : ''}, {saved.city}, {saved.state}{' '}
                              {saved.postalCode}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {addressMode === 'new' || !canPickSaved ? (
                  <div className="grid gap-3">
                    <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                      <label className="grid gap-1 text-sm font-bold">
                        Label
                        <Input
                          value={address.label}
                          onChange={(event) =>
                            setAddress({ ...address, label: event.target.value })
                          }
                          className={inputClass}
                        />
                      </label>
                      <label className="grid gap-1 text-sm font-bold">
                        Street address
                        <Input
                          value={address.line1}
                          onChange={(event) =>
                            setAddress({ ...address, line1: event.target.value })
                          }
                          className={inputClass}
                        />
                      </label>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-[1fr_120px_90px_120px]">
                      <label className="grid gap-1 text-sm font-bold">
                        City
                        <Input
                          value={address.city}
                          onChange={(event) =>
                            setAddress({ ...address, city: event.target.value })
                          }
                          className={inputClass}
                        />
                      </label>
                      <label className="grid gap-1 text-sm font-bold">
                        State
                        <Input
                          value={address.state}
                          onChange={(event) =>
                            setAddress({ ...address, state: event.target.value })
                          }
                          className={inputClass}
                        />
                      </label>
                      <label className="grid gap-1 text-sm font-bold">
                        ZIP
                        <Input
                          value={address.postalCode}
                          onChange={(event) =>
                            setAddress({ ...address, postalCode: event.target.value })
                          }
                          className={inputClass}
                          inputMode="numeric"
                        />
                      </label>
                      <label className="grid gap-1 text-sm font-bold">
                        Unit
                        <Input
                          value={address.unit}
                          onChange={(event) =>
                            setAddress({ ...address, unit: event.target.value })
                          }
                          className={inputClass}
                        />
                      </label>
                    </div>
                  </div>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm font-bold">
                    Window start (optional)
                    <Input
                      type="time"
                      value={windowStart}
                      onChange={(event) => setWindowStart(event.target.value)}
                      className={inputClass}
                    />
                  </label>
                  <label className="grid gap-1 text-sm font-bold">
                    Window end
                    <Input
                      type="time"
                      value={windowEnd}
                      onChange={(event) => setWindowEnd(event.target.value)}
                      className={inputClass}
                    />
                  </label>
                </div>
                <label className="grid gap-1 text-sm font-bold">
                  Delivery instructions
                  <textarea
                    value={deliveryInstructions}
                    onChange={(event) => setDeliveryInstructions(event.target.value)}
                    rows={2}
                    className="min-h-16 w-full rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    placeholder="Gate code, drop-off notes…"
                  />
                </label>
              </div>
            ) : null}
            <label className="grid gap-1 text-sm font-bold">
              Order notes
              <textarea
                value={customerNotes}
                onChange={(event) => setCustomerNotes(event.target.value)}
                rows={2}
                className="min-h-16 w-full rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="Notes visible to the team"
              />
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Portions</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-14 rounded-xl text-base font-black"
                onClick={() => addItem('TRAY')}
              >
                <Plus className="size-5" aria-hidden />
                Tray · {formatCents(priceFor('TRAY'))}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-14 rounded-xl text-base font-black"
                onClick={() => addItem('INDIVIDUAL')}
              >
                <Plus className="size-5" aria-hidden />
                Individual · {formatCents(priceFor('INDIVIDUAL'))}
              </Button>
            </div>
            {items.map((item, index) => (
              <div
                key={item.key}
                className={cn(
                  'grid gap-3 rounded-2xl border p-4',
                  item.allergyFlag ? 'border-destructive/50 bg-destructive/5' : 'border-border',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-black">
                    {index + 1}. {item.productSku === 'TRAY' ? 'Party Tray' : 'Individual Portion'}{' '}
                    · {formatCents(priceFor(item.productSku))}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-10 rounded-xl text-destructive"
                    onClick={() =>
                      setItems((current) => current.filter((entry) => entry.key !== item.key))
                    }
                    aria-label={`Remove portion ${index + 1}`}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                  <label className="grid gap-1 text-sm font-bold">
                    Protein
                    <select
                      value={item.proteinOption}
                      onChange={(event) =>
                        updateItem(item.key, {
                          proteinOption: event.target.value as ItemDraft['proteinOption'],
                        })
                      }
                      className={selectClass}
                    >
                      {Object.entries(PROTEIN_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label
                    className={cn(
                      'flex h-12 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-black',
                      item.allergyFlag
                        ? 'border-destructive bg-destructive text-destructive-foreground'
                        : 'border-input bg-background',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={item.allergyFlag}
                      onChange={(event) =>
                        updateItem(item.key, { allergyFlag: event.target.checked })
                      }
                      className="size-5"
                    />
                    Allergy
                  </label>
                </div>
                <label className="grid gap-1 text-sm font-bold">
                  Portion instructions
                  <Input
                    value={item.note}
                    onChange={(event) => updateItem(item.key, { note: event.target.value })}
                    className={cn(inputClass, item.allergyFlag && 'border-destructive/60')}
                    placeholder="NO SHRIMP, extra green onion, sauce on side…"
                  />
                </label>
              </div>
            ))}
            {!items.length ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                No portions yet. Add trays or individual portions above.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 lg:sticky lg:top-6">
        <Card>
          <CardHeader>
            <CardTitle>Total</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex justify-between text-sm font-semibold">
              <span>Subtotal</span>
              <span>{formatCents(subtotal)}</span>
            </div>
            <label className="grid gap-1 text-sm font-bold">
              Delivery fee ($)
              <Input
                value={fee}
                onChange={(event) => setFee(event.target.value)}
                className={inputClass}
                inputMode="decimal"
                placeholder="0.00"
              />
            </label>
            <label className="grid gap-1 text-sm font-bold">
              Discount ($)
              <Input
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
                className={inputClass}
                inputMode="decimal"
                placeholder="0.00"
              />
            </label>
            <div className="flex justify-between border-t border-border pt-3 text-xl font-black">
              <span>Total</span>
              <span>{formatCents(total)}</span>
            </div>
          </CardContent>
        </Card>

        {mode === 'create' ? (
          <Card>
            <CardHeader>
              <CardTitle>Deposit (optional)</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <label className="flex min-h-12 cursor-pointer items-center gap-2 text-sm font-bold">
                <input
                  type="checkbox"
                  checked={depositEnabled}
                  onChange={(event) => setDepositEnabled(event.target.checked)}
                  className="size-5"
                />
                Record a deposit now
              </label>
              {depositEnabled ? (
                <div className="grid gap-3">
                  <label className="grid gap-1 text-sm font-bold">
                    Amount ($)
                    <Input
                      value={depositAmount}
                      onChange={(event) => setDepositAmount(event.target.value)}
                      className={inputClass}
                      inputMode="decimal"
                      placeholder={(total / 100).toFixed(2)}
                    />
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['cash', 'zelle', 'venmo', 'other'] as const).map((method) => (
                      <Button
                        key={method}
                        type="button"
                        variant={depositMethod === method ? 'default' : 'outline'}
                        className="h-11 rounded-xl px-1 text-xs font-bold capitalize"
                        onClick={() => setDepositMethod(method)}
                      >
                        {method}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {error ? (
          <div className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm font-bold text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </div>
        ) : null}

        <Button
          type="button"
          className="h-14 rounded-2xl text-lg font-black"
          disabled={pending}
          onClick={() => void submit()}
        >
          {pending
            ? 'Saving…'
            : mode === 'create'
              ? `Create order · ${formatCents(total)}`
              : 'Save changes'}
        </Button>
      </div>
    </div>
  );
}
