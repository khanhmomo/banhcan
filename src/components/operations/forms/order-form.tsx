'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Minus,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  UserRound,
} from 'lucide-react';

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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const baseline = viewport.height;
    function onResize() {
      setOpen(viewport.height < baseline * 0.75);
    }
    viewport.addEventListener('resize', onResize);
    return () => viewport.removeEventListener('resize', onResize);
  }, []);
  return open;
}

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
  'h-10 w-full rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25';

type PersistedState = {
  customerMode: 'existing' | 'new';
  customerId: string | null;
  newName: string;
  newPhone: string;
  fulfillment: 'delivery' | 'pickup';
  savedAddressId: string;
  addressMode: 'saved' | 'new';
  address: AddressDraft;
  windowStart: string;
  windowEnd: string;
  deliveryInstructions: string;
  customerNotes: string;
  items: ItemDraft[];
  fee: string;
  discount: string;
  depositEnabled: boolean;
  depositAmount: string;
  depositMethod: 'cash' | 'zelle' | 'venmo' | 'other';
  detailsOpen: boolean;
  orderVersion?: number;
};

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

  const storageKey = `orderForm:${mode}:${order?.id ?? businessDate}`;

  const initialItems = (): ItemDraft[] =>
    order?.items.map((item) => ({
      key: item.itemId,
      itemId: item.itemId,
      productSku: item.productSku,
      proteinOption: item.proteinOption,
      note: item.note,
      allergyFlag: item.allergyFlag,
    })) ?? [];

  const initialAddress = (): AddressDraft =>
    order?.address
      ? { ...order.address }
      : initialCustomer?.savedAddresses[0]
        ? { ...initialCustomer.savedAddresses[0] }
        : emptyAddress;

  function loadPersisted(): PersistedState | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PersistedState;
      if (mode === 'edit' && parsed.orderVersion !== order?.version) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  const [persisted] = useState<PersistedState | null>(loadPersisted);
  const initialSnapshot = useRef<string>('');
  const bypassDiscardWarning = useRef(false);

  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>(
    persisted?.customerMode ?? 'existing',
  );
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<CustomerDto[]>([]);
  const [customer, setCustomer] = useState<CustomerDto | null>(() => {
    if (persisted?.customerId) {
      return (
        initialCustomers.find((entry) => entry.id === persisted.customerId) ??
        initialCustomer ??
        null
      );
    }
    return initialCustomer ?? null;
  });
  const [newName, setNewName] = useState(persisted?.newName ?? '');
  const [newPhone, setNewPhone] = useState(persisted?.newPhone ?? '');

  const [fulfillment, setFulfillment] = useState<'delivery' | 'pickup'>(
    persisted?.fulfillment ?? order?.fulfillment ?? 'delivery',
  );
  const [savedAddressId, setSavedAddressId] = useState(
    persisted?.savedAddressId ?? initialCustomer?.savedAddresses[0]?.id ?? '',
  );
  const [addressMode, setAddressMode] = useState<'saved' | 'new'>(
    persisted?.addressMode ?? (order?.address ? 'new' : 'saved'),
  );
  const [address, setAddress] = useState<AddressDraft>(persisted?.address ?? initialAddress());
  const [windowStart, setWindowStart] = useState(
    persisted?.windowStart ?? order?.requestedWindow?.startLocal ?? '',
  );
  const [windowEnd, setWindowEnd] = useState(
    persisted?.windowEnd ?? order?.requestedWindow?.endLocal ?? '',
  );
  const [deliveryInstructions, setDeliveryInstructions] = useState(
    persisted?.deliveryInstructions ?? order?.deliveryInstructions ?? '',
  );
  const [customerNotes, setCustomerNotes] = useState(
    persisted?.customerNotes ?? order?.customerNotes ?? '',
  );

  const [items, setItems] = useState<ItemDraft[]>(persisted?.items ?? initialItems());
  const [fee, setFee] = useState(persisted?.fee ?? centsToDollars(order?.feeCents ?? 0));
  const [discount, setDiscount] = useState(
    persisted?.discount ?? centsToDollars(order?.discountCents ?? 0),
  );

  const [depositEnabled, setDepositEnabled] = useState(persisted?.depositEnabled ?? false);
  const [depositAmount, setDepositAmount] = useState(persisted?.depositAmount ?? '');
  const [depositMethod, setDepositMethod] = useState<'cash' | 'zelle' | 'venmo' | 'other'>(
    persisted?.depositMethod ?? 'cash',
  );
  const [detailsOpen, setDetailsOpen] = useState(
    persisted?.detailsOpen ??
      Boolean(
        order?.requestedWindow ||
        order?.deliveryInstructions ||
        order?.customerNotes ||
        persisted?.windowStart,
      ),
  );
  const [expandedPortion, setExpandedPortion] = useState<string | null>(null);

  function currentSnapshot(): string {
    return JSON.stringify({
      customerMode,
      customerId: customer?.id ?? null,
      newName,
      newPhone,
      fulfillment,
      savedAddressId,
      addressMode,
      address,
      windowStart,
      windowEnd,
      deliveryInstructions,
      customerNotes,
      items,
      fee,
      discount,
      depositEnabled,
      depositAmount,
      depositMethod,
    });
  }

  useEffect(() => {
    if (!initialSnapshot.current) {
      initialSnapshot.current = currentSnapshot();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty = initialSnapshot.current !== '' && currentSnapshot() !== initialSnapshot.current;

  // Warn before closing/reloading with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!bypassDiscardWarning.current) event.preventDefault();
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Persist unsaved form state so navigation or refresh does not lose work.
  useEffect(() => {
    const handle = setTimeout(() => {
      const state: PersistedState = {
        customerMode,
        customerId: customer?.id ?? null,
        newName,
        newPhone,
        fulfillment,
        savedAddressId,
        addressMode,
        address,
        windowStart,
        windowEnd,
        deliveryInstructions,
        customerNotes,
        items,
        fee,
        discount,
        depositEnabled,
        depositAmount,
        depositMethod,
        detailsOpen,
        orderVersion: order?.version,
      };
      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify(state));
      } catch {
        // Storage unavailable — persistence is best-effort.
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [
    customerMode,
    customer,
    newName,
    newPhone,
    fulfillment,
    savedAddressId,
    addressMode,
    address,
    windowStart,
    windowEnd,
    deliveryInstructions,
    customerNotes,
    items,
    fee,
    discount,
    depositEnabled,
    depositAmount,
    depositMethod,
    detailsOpen,
    order?.version,
    storageKey,
  ]);

  useEffect(() => {
    const handle = setTimeout(() => {
      if (!search.trim()) {
        setResults([]);
        return;
      }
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
  const trayCount = items.filter((item) => item.productSku === 'TRAY').length;
  const individualCount = items.filter((item) => item.productSku === 'INDIVIDUAL').length;
  const customizedCount = items.filter(
    (item) => item.proteinOption !== 'regular' || item.note.trim() || item.allergyFlag,
  ).length;

  function makeItem(productSku: 'TRAY' | 'INDIVIDUAL'): ItemDraft {
    return {
      key: crypto.randomUUID(),
      productSku,
      proteinOption: 'regular',
      note: '',
      allergyFlag: false,
    };
  }

  function stepQuantity(productSku: 'TRAY' | 'INDIVIDUAL', delta: number) {
    setItems((current) => {
      if (delta > 0) {
        const item = makeItem(productSku);
        // Insert after the last item of the same sku to keep portions grouped.
        const lastIndex = current.map((entry) => entry.productSku).lastIndexOf(productSku);
        const next = [...current];
        next.splice(lastIndex + 1, 0, item);
        return next;
      }
      // Remove the last non-customized portion of this sku, else the last one.
      const indexes = current
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => entry.productSku === productSku);
      if (!indexes.length) return current;
      const plain = [...indexes]
        .reverse()
        .find(
          ({ entry }) =>
            entry.proteinOption === 'regular' && !entry.note.trim() && !entry.allergyFlag,
        );
      const target = (plain ?? indexes[indexes.length - 1]).index;
      return current.filter((_, index) => index !== target);
    });
  }

  function updateItem(key: string, patch: Partial<ItemDraft>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function selectCustomer(next: CustomerDto) {
    setCustomer(next);
    setSearch('');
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
            ? [{ ...address, label: address.label || 'Home', id: '' }]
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
        setError('Select or create a customer first.');
        return;
      }
      if (!items.length) {
        setError('Add at least one portion.');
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
      bypassDiscardWarning.current = true;
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // best-effort
      }
      idempotencyKey.current = crypto.randomUUID();
      router.push(`/orders/${result.id}`);
      router.refresh();
    });
  }

  const canPickSaved = Boolean(customer && customer.savedAddresses.length > 0);
  const keyboardOpen = useKeyboardOpen();

  const customerReady =
    mode === 'edit'
      ? true
      : customerMode === 'existing'
        ? Boolean(customer)
        : Boolean(newName.trim() && newPhone.trim());
  const addressReady =
    fulfillment === 'pickup' ||
    (addressMode === 'saved' && savedAddressId) ||
    Boolean(address.line1.trim() && address.city.trim());
  const canSubmit = customerReady && items.length > 0 && Boolean(addressReady) && !pending;

  function confirmDiscard(): boolean {
    if (!dirty) return true;
    return window.confirm('Discard unsaved changes?');
  }

  function goBack() {
    if (!confirmDiscard()) return;
    bypassDiscardWarning.current = true;
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // best-effort
    }
    if (mode === 'edit' && order) {
      router.push(`/orders/${order.id}`);
    } else {
      router.push(`/orders?date=${businessDate}`);
    }
  }

  const trayPrice = priceFor('TRAY');
  const individualPrice = priceFor('INDIVIDUAL');

  const summaryContent = (
    <>
      <div className="grid gap-1.5 text-sm">
        <div className="flex justify-between text-muted-foreground">
          <span>
            {trayCount} tray{trayCount === 1 ? '' : 's'} · {individualCount} portion
            {individualCount === 1 ? '' : 's'}
          </span>
          <span className="tabular-nums">{formatCents(subtotal)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Delivery fee</span>
          <div className="relative w-24">
            <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted-foreground">
              $
            </span>
            <Input
              value={fee}
              onChange={(event) => setFee(event.target.value)}
              aria-label="Delivery fee in dollars"
              inputMode="decimal"
              placeholder="0.00"
              className="h-8 pl-5 text-right tabular-nums"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Discount</span>
          <div className="relative w-24">
            <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted-foreground">
              $
            </span>
            <Input
              value={discount}
              onChange={(event) => setDiscount(event.target.value)}
              aria-label="Discount in dollars"
              inputMode="decimal"
              placeholder="0.00"
              className="h-8 pl-5 text-right tabular-nums"
            />
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-baseline justify-between border-t border-border pt-3">
        <span className="text-sm font-medium text-muted-foreground">Total</span>
        <span className="text-xl font-semibold tracking-tight tabular-nums">
          {formatCents(total)}
        </span>
      </div>
    </>
  );

  const primaryLabel = pending
    ? 'Saving…'
    : mode === 'create'
      ? `Create order · ${formatCents(total)}`
      : 'Save changes';

  return (
    <div className="pb-24 lg:pb-8">
      <div className="mb-3 lg:hidden">
        <button
          type="button"
          onClick={goBack}
          className="flex h-9 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronLeft className="size-4" aria-hidden />
          Cancel
        </button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px] lg:items-start">
        <div className="grid min-w-0 gap-4">
          {/* Customer */}
          {mode === 'create' ? (
            <section className="rounded-lg border border-border bg-card">
              <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <h2 className="text-sm font-semibold">Customer</h2>
                <div className="flex rounded-md border border-input p-0.5">
                  {(['existing', 'new'] as const).map((nextMode) => (
                    <button
                      key={nextMode}
                      type="button"
                      onClick={() => setCustomerMode(nextMode)}
                      className={cn(
                        'h-7 rounded px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        customerMode === nextMode
                          ? 'bg-secondary text-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {nextMode === 'existing' ? 'Existing' : 'New'}
                    </button>
                  ))}
                </div>
              </header>
              <div className="px-4 py-3">
                {customerMode === 'existing' ? (
                  customer ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary">
                          <UserRound className="size-4 text-muted-foreground" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{customer.displayName}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {formatPhone(customer.phoneE164)}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCustomer(null)}
                      >
                        Change
                      </Button>
                    </div>
                  ) : (
                    <div className="grid gap-2">
                      <div className="relative">
                        <Search
                          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                        <Input
                          value={search}
                          onChange={(event) => setSearch(event.target.value)}
                          placeholder="Search name or phone"
                          aria-label="Search customers"
                          className="pl-8"
                          autoFocus={mode === 'create'}
                        />
                      </div>
                      {displayedCustomers.length ? (
                        <ul className="max-h-52 divide-y divide-border/60 overflow-y-auto rounded-md border border-border">
                          {displayedCustomers.slice(0, 8).map((entry) => (
                            <li key={entry.id}>
                              <button
                                type="button"
                                onClick={() => selectCustomer(entry)}
                                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                              >
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-medium">
                                    {entry.displayName}
                                  </span>
                                  <span className="block text-xs text-muted-foreground tabular-nums">
                                    {formatPhone(entry.phoneE164)}
                                  </span>
                                </span>
                                {entry.savedAddresses[0] ? (
                                  <span className="hidden max-w-40 truncate text-xs text-muted-foreground sm:block">
                                    {entry.savedAddresses[0].line1}
                                  </span>
                                ) : null}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="py-1 text-xs text-muted-foreground">
                          {search.trim()
                            ? 'No matching customers — switch to New to create one.'
                            : 'Start typing to search, or pick New for a first-time customer.'}
                        </p>
                      )}
                    </div>
                  )
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      value={newName}
                      onChange={(event) => setNewName(event.target.value)}
                      placeholder="Customer name"
                      aria-label="New customer name"
                    />
                    <Input
                      value={newPhone}
                      onChange={(event) => setNewPhone(event.target.value)}
                      placeholder="Phone number"
                      aria-label="New customer phone"
                      inputMode="tel"
                    />
                  </div>
                )}
              </div>
            </section>
          ) : null}

          {/* Portions */}
          <section className="rounded-lg border border-border bg-card">
            <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <h2 className="text-sm font-semibold">Portions</h2>
              {items.length ? (
                <span className="text-xs text-muted-foreground">
                  {items.length} total
                  {customizedCount ? ` · ${customizedCount} customized` : ''}
                </span>
              ) : null}
            </header>
            <div className="px-4 py-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    { sku: 'TRAY', name: 'Party Tray', price: trayPrice, count: trayCount },
                    {
                      sku: 'INDIVIDUAL',
                      name: 'Individual Portion',
                      price: individualPrice,
                      count: individualCount,
                    },
                  ] as const
                ).map((product) => (
                  <div
                    key={product.sku}
                    className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{product.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {formatCents(product.price)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Remove one ${product.name}`}
                        disabled={!product.count}
                        onClick={() => stepQuantity(product.sku, -1)}
                        className="flex size-9 items-center justify-center rounded-md border border-input text-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                      >
                        <Minus className="size-4" aria-hidden />
                      </button>
                      <span
                        className="w-7 text-center text-sm font-semibold tabular-nums"
                        aria-live="polite"
                      >
                        {product.count}
                      </span>
                      <button
                        type="button"
                        aria-label={`Add one ${product.name}`}
                        onClick={() => stepQuantity(product.sku, 1)}
                        className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Plus className="size-4" aria-hidden />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {items.length ? (
                <ul className="mt-3 divide-y divide-border/60 border-t border-border">
                  {items.map((item, index) => {
                    const customized = Boolean(
                      item.proteinOption !== 'regular' || item.note.trim() || item.allergyFlag,
                    );
                    const expanded = expandedPortion === item.key || customized;
                    return (
                      <li key={item.key} className="py-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPortion((current) =>
                                current === item.key ? null : item.key,
                              )
                            }
                            aria-expanded={expanded}
                            aria-label={`Portion ${index + 1} details`}
                            className="flex min-w-0 flex-1 items-center gap-2 rounded-sm py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="w-5 shrink-0 text-xs text-muted-foreground tabular-nums">
                              {index + 1}
                            </span>
                            <span className="shrink-0 text-sm font-medium">
                              {item.productSku === 'TRAY' ? 'Tray' : 'Portion'}
                            </span>
                            <span
                              className={cn(
                                'min-w-0 truncate text-xs',
                                item.allergyFlag
                                  ? 'font-semibold text-destructive'
                                  : 'text-muted-foreground',
                              )}
                            >
                              {item.allergyFlag ? 'Allergy — ' : ''}
                              {item.proteinOption !== 'regular'
                                ? PROTEIN_LABELS[item.proteinOption]
                                : ''}
                              {item.note
                                ? `${item.proteinOption !== 'regular' ? ' · ' : ''}${item.note}`
                                : ''}
                              {!customized ? 'Regular' : ''}
                            </span>
                            <ChevronDown
                              className={cn(
                                'ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform',
                                expanded && 'rotate-180',
                              )}
                              aria-hidden
                            />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove portion ${index + 1}`}
                            onClick={() =>
                              setItems((current) =>
                                current.filter((entry) => entry.key !== item.key),
                              )
                            }
                            className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                          </button>
                        </div>
                        {expanded ? (
                          <div className="mt-2 grid gap-2 pl-7">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={item.proteinOption}
                                onChange={(event) =>
                                  updateItem(item.key, {
                                    proteinOption: event.target.value as ItemDraft['proteinOption'],
                                  })
                                }
                                aria-label={`Protein for portion ${index + 1}`}
                                className={cn(selectClass, 'h-9 w-auto min-w-36 text-xs')}
                              >
                                {Object.entries(PROTEIN_LABELS).map(([value, label]) => (
                                  <option key={value} value={value}>
                                    {label}
                                  </option>
                                ))}
                              </select>
                              <label
                                className={cn(
                                  'flex h-9 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                                  item.allergyFlag
                                    ? 'border-destructive/40 bg-destructive/10 text-destructive'
                                    : 'border-input text-muted-foreground hover:text-foreground',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={item.allergyFlag}
                                  onChange={(event) =>
                                    updateItem(item.key, { allergyFlag: event.target.checked })
                                  }
                                  className="size-3.5 accent-destructive"
                                />
                                Allergy
                              </label>
                            </div>
                            <Input
                              value={item.note}
                              onChange={(event) =>
                                updateItem(item.key, { note: event.target.value })
                              }
                              aria-label={`Instructions for portion ${index + 1}`}
                              placeholder="Instructions — extra green onion, sauce on side…"
                              className="h-9 text-sm"
                            />
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">
                  Use the steppers above to add trays and portions.
                </p>
              )}
            </div>
          </section>

          {/* Fulfillment */}
          <section className="rounded-lg border border-border bg-card">
            <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <h2 className="text-sm font-semibold">Fulfillment</h2>
              <div className="flex rounded-md border border-input p-0.5">
                {(['delivery', 'pickup'] as const).map((next) => (
                  <button
                    key={next}
                    type="button"
                    onClick={() => setFulfillment(next)}
                    className={cn(
                      'h-7 rounded px-3 text-xs font-medium capitalize transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      fulfillment === next
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {next}
                  </button>
                ))}
              </div>
            </header>
            <div className="grid gap-3 px-4 py-3">
              {fulfillment === 'delivery' ? (
                <>
                  {canPickSaved ? (
                    <div className="flex flex-wrap gap-1.5">
                      {customer!.savedAddresses.map((saved) => (
                        <button
                          key={saved.id}
                          type="button"
                          onClick={() => {
                            setAddressMode('saved');
                            setSavedAddressId(saved.id);
                            setAddress({ ...saved });
                          }}
                          className={cn(
                            'flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            addressMode === 'saved' && savedAddressId === saved.id
                              ? 'border-primary/50 bg-primary/5 text-foreground'
                              : 'border-input text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {addressMode === 'saved' && savedAddressId === saved.id ? (
                            <Check className="size-3 text-primary" aria-hidden />
                          ) : null}
                          <span>
                            <span className="font-medium">{saved.label}</span> — {saved.line1}
                            {saved.unit ? ` ${saved.unit}` : ''}, {saved.city}
                          </span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setAddressMode('new')}
                        className={cn(
                          'rounded-md border px-2.5 py-1.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          addressMode === 'new'
                            ? 'border-primary/50 bg-primary/5 text-foreground'
                            : 'border-input text-muted-foreground hover:text-foreground',
                        )}
                      >
                        Different address
                      </button>
                    </div>
                  ) : null}
                  {!canPickSaved || addressMode === 'new' ? (
                    <div className="grid gap-2">
                      <Input
                        value={address.line1}
                        onChange={(event) => setAddress({ ...address, line1: event.target.value })}
                        placeholder="Street address"
                        aria-label="Street address"
                      />
                      <div className="grid grid-cols-[1fr_5rem_5.5rem] gap-2 sm:grid-cols-[1fr_6rem_4rem_6rem]">
                        <Input
                          value={address.city}
                          onChange={(event) => setAddress({ ...address, city: event.target.value })}
                          placeholder="City"
                          aria-label="City"
                        />
                        <Input
                          value={address.state}
                          onChange={(event) =>
                            setAddress({ ...address, state: event.target.value })
                          }
                          placeholder="State"
                          aria-label="State"
                          className="hidden sm:flex"
                        />
                        <Input
                          value={address.unit}
                          onChange={(event) => setAddress({ ...address, unit: event.target.value })}
                          placeholder="Unit"
                          aria-label="Unit"
                        />
                        <Input
                          value={address.postalCode}
                          onChange={(event) =>
                            setAddress({ ...address, postalCode: event.target.value })
                          }
                          placeholder="ZIP"
                          aria-label="ZIP code"
                          inputMode="numeric"
                          className="hidden sm:flex"
                        />
                      </div>
                    </div>
                  ) : null}
                </>
              ) : null}

              <button
                type="button"
                onClick={() => setDetailsOpen((open) => !open)}
                aria-expanded={detailsOpen}
                className="flex items-center gap-1.5 rounded-sm py-1 text-left text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronDown
                  className={cn('size-3.5 transition-transform', detailsOpen && 'rotate-180')}
                  aria-hidden
                />
                {detailsOpen ? 'Hide' : 'Show'} time window, instructions and notes
              </button>
              {detailsOpen ? (
                <div className="grid gap-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      Window start
                      <Input
                        type="time"
                        value={windowStart}
                        onChange={(event) => setWindowStart(event.target.value)}
                        className="h-9"
                      />
                    </label>
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      Window end
                      <Input
                        type="time"
                        value={windowEnd}
                        onChange={(event) => setWindowEnd(event.target.value)}
                        className="h-9"
                      />
                    </label>
                  </div>
                  {fulfillment === 'delivery' ? (
                    <Input
                      value={deliveryInstructions}
                      onChange={(event) => setDeliveryInstructions(event.target.value)}
                      placeholder="Delivery instructions — gate code, drop-off notes"
                      aria-label="Delivery instructions"
                      className="h-9 text-sm"
                    />
                  ) : null}
                  <Input
                    value={customerNotes}
                    onChange={(event) => setCustomerNotes(event.target.value)}
                    placeholder="Order notes visible to the team"
                    aria-label="Order notes"
                    className="h-9 text-sm"
                  />
                </div>
              ) : null}
            </div>
          </section>

          {/* Deposit */}
          {mode === 'create' ? (
            <section className="rounded-lg border border-border bg-card">
              <div className="px-4 py-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={depositEnabled}
                    onChange={(event) => setDepositEnabled(event.target.checked)}
                    className="size-4 accent-primary"
                  />
                  Record a deposit now
                </label>
                {depositEnabled ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <div className="relative w-32">
                      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">
                        $
                      </span>
                      <Input
                        value={depositAmount}
                        onChange={(event) => setDepositAmount(event.target.value)}
                        aria-label="Deposit amount in dollars"
                        inputMode="decimal"
                        placeholder={(total / 100).toFixed(2)}
                        className="h-9 pl-6 tabular-nums"
                      />
                    </div>
                    <div className="flex rounded-md border border-input p-0.5">
                      {(['cash', 'zelle', 'venmo', 'other'] as const).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setDepositMethod(method)}
                          className={cn(
                            'h-8 rounded px-2.5 text-xs font-medium capitalize transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            depositMethod === method
                              ? 'bg-secondary text-foreground'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {method}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>

        {/* Desktop summary sidebar */}
        <aside className="hidden lg:block lg:sticky lg:top-5">
          <section className="rounded-lg border border-border bg-card px-4 py-3">
            <h2 className="mb-2 text-sm font-semibold">Summary</h2>
            {summaryContent}
            {error ? (
              <p
                role="alert"
                className="mt-3 flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-xs text-destructive"
              >
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {error}
              </p>
            ) : null}
            <Button
              type="button"
              className="mt-4 h-11 w-full"
              disabled={!canSubmit}
              onClick={() => void submit()}
            >
              {primaryLabel}
            </Button>
            {!canSubmit && !pending ? (
              <p className="mt-2 text-center text-xs text-muted-foreground">
                {!customerReady
                  ? 'Select or enter a customer to continue.'
                  : !items.length
                    ? 'Add at least one portion to continue.'
                    : fulfillment === 'delivery'
                      ? 'Enter a delivery address to continue.'
                      : ''}
              </p>
            ) : null}
          </section>
        </aside>
      </div>

      {/* Mobile inline summary + sticky action bar */}
      <section className="mt-4 rounded-lg border border-border bg-card px-4 py-3 lg:hidden">
        {summaryContent}
      </section>
      {error ? (
        <p
          role="alert"
          className="mt-3 flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive lg:hidden"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
      <div
        className={cn(
          'fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] lg:hidden',
          keyboardOpen && 'hidden',
        )}
      >
        <Button
          type="button"
          className="h-11 w-full"
          disabled={!canSubmit}
          onClick={() => void submit()}
        >
          {primaryLabel}
        </Button>
      </div>
    </div>
  );
}
