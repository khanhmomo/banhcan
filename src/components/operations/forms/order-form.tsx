'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import {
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
import { clearUnsavedWork, registerUnsavedWork } from '@/lib/unsaved-work';
import { formatPhone, PROTEIN_LABELS } from '@/lib/labels';
import { vi } from '@/lib/vi';
import { cn } from '@/lib/utils';
import {
  createCustomerAction,
  createOrderAction,
  searchCustomersAction,
  updateOrderAction,
} from '@/server/actions/operations';
import type { CustomerDto, OrderDto, ProductDto } from '@/server/dto';
import { Button } from '@/components/ui/button';
import { LocationInput } from '@/components/operations/forms/location-input';
import { Input } from '@/components/ui/input';

type ItemDraft = {
  key: string;
  itemId?: string;
  productSku: 'STANDARD' | 'TOM_ONLY' | 'BO_ONLY' | 'PARTY_TRAY' | 'CUSTOM' | 'TRAY' | 'INDIVIDUAL';
  quantity: number;
  /** Snapshot or catalog unit price — display and subtotal only; the server
   * re-resolves authoritative prices on save. */
  unitPriceCents: number;
  /** Existing line's snapshotted name — display fallback for legacy items
   * whose skus are no longer in the active catalog. */
  snapshotName?: string;
  customName?: string;
  proteinOption?: 'regular' | 'beef_only' | 'no_shrimp' | 'custom';
  note: string;
  allergyFlag: boolean;
};

function dollarsToCents(value: string) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

function centsToDollars(cents: number) {
  return cents ? (cents / 100).toFixed(2) : '';
}

type PersistedState = {
  customerMode: 'existing' | 'new';
  customerId: string | null;
  newName: string;
  newPhone: string;
  fulfillment: 'delivery' | 'pickup';
  location: { text: string; locationId?: string };
  unit: string;
  windowStart: string;
  windowEnd: string;
  deliveryInstructions: string;
  customerNotes: string;
  items: ItemDraft[];
  fee: string;
  discount: string;
  depositEnabled: boolean;
  depositAmount: string;
  depositMethod: 'cash' | 'zelle';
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
  // Hydration-safe mount detection: server and first client render agree on
  // the empty shell; drafts restore before the interactive form appears.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const storageKey = `orderForm:${mode}:${order?.id ?? businessDate}`;

  const initialItems = (): ItemDraft[] =>
    order?.items.map((item) => ({
      key: item.itemId,
      itemId: item.itemId,
      productSku: item.productSku,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      snapshotName: item.productName,
      customName: item.productSku === 'CUSTOM' ? item.productName : undefined,
      proteinOption: item.proteinOption,
      note: item.note,
      allergyFlag: item.allergyFlag,
    })) ?? [];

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
  const [location, setLocation] = useState<{ text: string; locationId?: string }>(
    persisted?.location ??
      (order?.location
        ? { text: order.location.text, locationId: order.location.locationId }
        : { text: '' }),
  );
  const [unit, setUnit] = useState(persisted?.unit ?? order?.location?.unit ?? '');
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
  const [depositMethod, setDepositMethod] = useState<'cash' | 'zelle'>(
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
      location,
      unit,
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

  const [initialSnapshot] = useState(() => currentSnapshot());
  const dirty = currentSnapshot() !== initialSnapshot;

  // Expose unsaved or in-flight work to the PWA update lifecycle so an
  // application update can never silently destroy it.
  const unsavedLabel = vi.pwa.unsavedOrderForm;
  useEffect(() => {
    if (!dirty && !pending) return;
    registerUnsavedWork(storageKey, unsavedLabel);
    return () => clearUnsavedWork(storageKey);
  }, [dirty, pending, storageKey, unsavedLabel]);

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
      if (bypassDiscardWarning.current) return;
      const state: PersistedState = {
        customerMode,
        customerId: customer?.id ?? null,
        newName,
        newPhone,
        fulfillment,
        location,
        unit,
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
    location,
    unit,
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

  function catalogPrice(sku: string) {
    return products.find((product) => product.sku === sku)?.priceCents ?? 0;
  }

  function lineCents(item: ItemDraft) {
    const unit =
      item.productSku === 'CUSTOM'
        ? item.unitPriceCents
        : catalogPrice(item.productSku) || item.unitPriceCents;
    return unit * item.quantity;
  }

  const subtotal = items.reduce((sum, item) => sum + lineCents(item), 0);
  const total = Math.max(subtotal + dollarsToCents(fee) - dollarsToCents(discount), 0);
  const unitCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const customizedCount = items.filter((item) => item.note.trim() || item.allergyFlag).length;

  function quantityOf(productSku: string) {
    return items.find((item) => item.productSku === productSku)?.quantity ?? 0;
  }

  // One line per catalog product: the stepper adjusts that line's quantity,
  // creating it on first use and removing it when it returns to zero.
  function stepQuantity(product: ProductDto, delta: number) {
    setItems((current) => {
      const existing = current.find((item) => item.productSku === product.sku);
      if (!existing) {
        if (delta <= 0) return current;
        return [
          ...current,
          {
            key: crypto.randomUUID(),
            productSku: product.sku as ItemDraft['productSku'],
            quantity: 1,
            unitPriceCents: product.priceCents,
            note: '',
            allergyFlag: false,
          },
        ];
      }
      const nextQuantity = existing.quantity + delta;
      if (nextQuantity <= 0) return current.filter((item) => item.key !== existing.key);
      return current.map((item) =>
        item.key === existing.key ? { ...item, quantity: nextQuantity } : item,
      );
    });
  }

  function addCustomItem() {
    const key = crypto.randomUUID();
    setItems((current) => [
      ...current,
      {
        key,
        productSku: 'CUSTOM',
        quantity: 1,
        unitPriceCents: 0,
        customName: '',
        note: '',
        allergyFlag: false,
      },
    ]);
    setExpandedPortion(key);
  }

  function updateItem(key: string, patch: Partial<ItemDraft>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function selectCustomer(next: CustomerDto) {
    setCustomer(next);
    setSearch('');
  }

  async function submit() {
    setError('');
    startTransition(async () => {
      let customerId = customer?.id ?? '';
      if (mode === 'create' && customerMode === 'new') {
        const created = await createCustomerAction({
          displayName: newName,
          phone: newPhone,
          savedAddresses: [],
        });
        if (!created.ok || !created.id) {
          setError(created.ok ? 'Không tạo được khách hàng' : created.error);
          return;
        }
        customerId = created.id;
      }
      if (!customerId) {
        setError(vi.orderForm.selectCustomerFirst);
        return;
      }
      if (!items.length) {
        setError(vi.orderForm.addPortionFirst);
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
          quantity: item.quantity,
          customName: item.productSku === 'CUSTOM' ? item.customName?.trim() : undefined,
          customPriceCents: item.productSku === 'CUSTOM' ? item.unitPriceCents : undefined,
          proteinOption: item.proteinOption,
          note: item.note,
          allergyFlag: item.allergyFlag,
        })),
        feeCents: dollarsToCents(fee),
        discountCents: dollarsToCents(discount),
      };
      if (fulfillment === 'delivery') {
        payload.locationText = location.text;
        if (location.locationId) payload.locationId = location.locationId;
        payload.unit = unit;
      }

      let result;
      if (mode === 'create') {
        payload.creationIdempotencyKey = idempotencyKey.current;
        if (depositEnabled && dollarsToCents(depositAmount) > 0) {
          payload.deposit = {
            amountCents: dollarsToCents(depositAmount),
            method: depositMethod,
            idempotencyKey: `${idempotencyKey.current}-deposit`,
            note: 'Đặt cọc khi tạo đơn',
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

  const customerReady =
    mode === 'edit'
      ? true
      : customerMode === 'existing'
        ? Boolean(customer)
        : Boolean(newName.trim() && newPhone.trim());
  const locationReady = fulfillment === 'pickup' || Boolean(location.text.trim());
  const canSubmit = customerReady && items.length > 0 && locationReady && !pending;

  function confirmDiscard(): boolean {
    if (!dirty) return true;
    return window.confirm(vi.orderForm.discardConfirm);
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

  const summaryContent = (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 text-sm">
        <div className="flex justify-between text-muted-foreground">
          <span>{unitCount} sản phẩm</span>
          <span className="tabular-nums">{formatCents(subtotal)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{vi.orderForm.deliveryFee}</span>
          <div className="relative w-24">
            <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted-foreground">
              $
            </span>
            <Input
              value={fee}
              onChange={(event) => setFee(event.target.value)}
              aria-label={vi.orderForm.deliveryFee}
              inputMode="decimal"
              placeholder="0.00"
              className="h-8 pl-5 text-right tabular-nums"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{vi.orderForm.discount}</span>
          <div className="relative w-24">
            <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted-foreground">
              $
            </span>
            <Input
              value={discount}
              onChange={(event) => setDiscount(event.target.value)}
              aria-label={vi.orderForm.discount}
              inputMode="decimal"
              placeholder="0.00"
              className="h-8 pl-5 text-right tabular-nums"
            />
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-baseline justify-between border-t border-border pt-3">
        <span className="text-sm font-medium text-muted-foreground">{vi.orderForm.total}</span>
        <span className="text-xl font-semibold tracking-tight tabular-nums">
          {formatCents(total)}
        </span>
      </div>
    </>
  );

  const primaryLabel = pending
    ? vi.common.saving
    : mode === 'create'
      ? `${vi.orderForm.createOrderTotal} · ${formatCents(total)}`
      : vi.common.saveChanges;

  if (!mounted) {
    return <div className="pb-24 lg:pb-8" aria-busy="true" />;
  }

  return (
    <div className="pb-24 lg:pb-8">
      <div className="mb-3 lg:hidden">
        <button
          type="button"
          onClick={goBack}
          className="flex h-9 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronLeft className="size-4" aria-hidden />
          {vi.common.cancel}
        </button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[1fr_320px] lg:items-start">
        <div className="grid grid-cols-[minmax(0,1fr)] min-w-0 gap-4">
          {/* Customer */}
          {mode === 'create' ? (
            <section className="rounded-lg border border-border bg-card">
              <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <h2 className="text-sm font-semibold">{vi.orderForm.customerSection}</h2>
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
                      {vi.orderForm[nextMode]}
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
                        {vi.common.change}
                      </Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                      <div className="relative">
                        <Search
                          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                        <Input
                          value={search}
                          onChange={(event) => setSearch(event.target.value)}
                          placeholder={vi.customers.searchPlaceholder}
                          aria-label={vi.common.search}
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
                          {search.trim() ? vi.customers.empty : vi.customers.startTyping}
                        </p>
                      )}
                    </div>
                  )
                ) : (
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
                    <Input
                      value={newName}
                      onChange={(event) => setNewName(event.target.value)}
                      placeholder={vi.customers.nameLabel}
                      aria-label={vi.customers.nameLabel}
                    />
                    <Input
                      value={newPhone}
                      onChange={(event) => setNewPhone(event.target.value)}
                      placeholder={vi.customers.phoneLabel}
                      aria-label={vi.customers.phoneLabel}
                      inputMode="tel"
                    />
                  </div>
                )}
              </div>
            </section>
          ) : null}

          {/* Products */}
          <section className="rounded-lg border border-border bg-card">
            <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <h2 className="text-sm font-semibold">Sản phẩm</h2>
              {items.length ? (
                <span className="text-xs text-muted-foreground">
                  {unitCount} sản phẩm
                  {customizedCount ? ` · ${customizedCount} ghi chú` : ''}
                </span>
              ) : null}
            </header>
            <div className="px-4 py-3">
              <div className="grid grid-cols-2 gap-2">
                {products.map((product) => {
                  const count = quantityOf(product.sku);
                  return (
                    <div
                      key={product.sku}
                      className="flex flex-col justify-between gap-1.5 rounded-md border border-border px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{product.name}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {formatCents(product.priceCents)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 self-end">
                        <button
                          type="button"
                          aria-label={`Bớt một ${product.name}`}
                          disabled={!count}
                          onClick={() => stepQuantity(product, -1)}
                          className="flex size-9 items-center justify-center rounded-md border border-input text-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                        >
                          <Minus className="size-4" aria-hidden />
                        </button>
                        <span
                          className="w-7 text-center text-sm font-semibold tabular-nums"
                          aria-live="polite"
                        >
                          {count}
                        </span>
                        <button
                          type="button"
                          aria-label={`Thêm một ${product.name}`}
                          onClick={() => stepQuantity(product, 1)}
                          className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Plus className="size-4" aria-hidden />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={addCustomItem}
                className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-input text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="size-3.5" aria-hidden />
                Thêm sản phẩm khác
              </button>

              {items.length ? (
                <ul className="mt-3 divide-y divide-border/60 border-t border-border">
                  {items.map((item, index) => {
                    const isCustom = item.productSku === 'CUSTOM';
                    const expanded = expandedPortion === item.key || isCustom;
                    const displayName = isCustom
                      ? item.customName?.trim() || 'Sản phẩm khác'
                      : (products.find((product) => product.sku === item.productSku)?.name ??
                        item.snapshotName ??
                        item.customName ??
                        item.productSku);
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
                            aria-label={`Sản phẩm ${index + 1}`}
                            className="flex min-w-0 flex-1 items-center gap-2 rounded-sm py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="w-8 shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                              {item.quantity}×
                            </span>
                            <span className="shrink-0 text-sm font-medium">{displayName}</span>
                            <span
                              className={cn(
                                'min-w-0 flex-1 basis-0 truncate text-xs',
                                item.allergyFlag
                                  ? 'font-semibold text-destructive'
                                  : 'text-muted-foreground',
                              )}
                            >
                              {item.allergyFlag ? `${vi.orderForm.allergy} — ` : ''}
                              {item.proteinOption && item.proteinOption !== 'regular'
                                ? PROTEIN_LABELS[item.proteinOption]
                                : ''}
                              {item.note
                                ? `${item.proteinOption && item.proteinOption !== 'regular' ? ' · ' : ''}${item.note}`
                                : ''}
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {formatCents(lineCents(item))}
                            </span>
                            <ChevronDown
                              className={cn(
                                'size-3.5 shrink-0 text-muted-foreground transition-transform',
                                expanded && 'rotate-180',
                              )}
                              aria-hidden
                            />
                          </button>
                          <button
                            type="button"
                            aria-label={`${vi.orderForm.removePortion} ${index + 1}`}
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
                          <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 pl-10">
                            {isCustom ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <Input
                                    value={item.customName ?? ''}
                                    onChange={(event) =>
                                      updateItem(item.key, { customName: event.target.value })
                                    }
                                    aria-label="Tên sản phẩm khác"
                                    placeholder="Tên sản phẩm"
                                    className="h-9 flex-1 text-sm"
                                  />
                                  <div className="relative w-24 shrink-0">
                                    <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted-foreground">
                                      $
                                    </span>
                                    <Input
                                      value={centsToDollars(item.unitPriceCents)}
                                      onChange={(event) =>
                                        updateItem(item.key, {
                                          unitPriceCents: dollarsToCents(event.target.value),
                                        })
                                      }
                                      aria-label="Đơn giá"
                                      inputMode="decimal"
                                      placeholder="0.00"
                                      className="h-9 pl-5 text-right tabular-nums"
                                    />
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      aria-label="Bớt một"
                                      disabled={item.quantity <= 1}
                                      onClick={() =>
                                        updateItem(item.key, { quantity: item.quantity - 1 })
                                      }
                                      className="flex size-9 items-center justify-center rounded-md border border-input outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                                    >
                                      <Minus className="size-4" aria-hidden />
                                    </button>
                                    <span className="w-6 text-center text-sm font-semibold tabular-nums">
                                      {item.quantity}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label="Thêm một"
                                      onClick={() =>
                                        updateItem(item.key, { quantity: item.quantity + 1 })
                                      }
                                      className="flex size-9 items-center justify-center rounded-md border border-input outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <Plus className="size-4" aria-hidden />
                                    </button>
                                  </div>
                                </div>
                              </>
                            ) : null}
                            <div className="flex flex-wrap items-center gap-2">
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
                                {vi.orderForm.allergy}
                              </label>
                            </div>
                            <Input
                              value={item.note}
                              onChange={(event) =>
                                updateItem(item.key, { note: event.target.value })
                              }
                              aria-label={`${vi.orderForm.instructions} — sản phẩm ${index + 1}`}
                              placeholder={vi.orderForm.instructionsPlaceholder}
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
                  Dùng nút cộng/trừ ở trên để thêm sản phẩm.
                </p>
              )}
            </div>
          </section>

          {/* Fulfillment */}
          <section className="rounded-lg border border-border bg-card">
            <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-border px-4 py-2.5">
              <h2 className="text-sm font-semibold">{vi.fulfillment.label}</h2>
              <div className="flex rounded-md border border-input p-0.5">
                {(['delivery', 'pickup'] as const).map((next) => (
                  <button
                    key={next}
                    type="button"
                    onClick={() => setFulfillment(next)}
                    className={cn(
                      'h-7 rounded px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      fulfillment === next
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {vi.fulfillment[next]}
                  </button>
                ))}
              </div>
            </header>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 px-4 py-3">
              {fulfillment === 'delivery' ? (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                  <LocationInput value={location} onChange={setLocation} />
                  <Input
                    value={unit}
                    onChange={(event) => setUnit(event.target.value)}
                    placeholder={vi.orderForm.unitPlaceholder}
                    aria-label={vi.orderForm.unitPlaceholder}
                    className="h-9 text-sm"
                  />
                </div>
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
                {detailsOpen ? 'Ẩn' : 'Hiện'} giờ giao, hướng dẫn và ghi chú
              </button>
              {detailsOpen ? (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid grid-cols-[minmax(0,1fr)] gap-1 text-xs font-medium text-muted-foreground">
                      Giờ bắt đầu
                      <Input
                        type="time"
                        value={windowStart}
                        onChange={(event) => setWindowStart(event.target.value)}
                        className="h-9"
                      />
                    </label>
                    <label className="grid grid-cols-[minmax(0,1fr)] gap-1 text-xs font-medium text-muted-foreground">
                      Giờ kết thúc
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
                      placeholder={vi.orderForm.deliveryInstructionsPlaceholder}
                      aria-label={vi.orderForm.deliveryInstructions}
                      className="h-9 text-sm"
                    />
                  ) : null}
                  <Input
                    value={customerNotes}
                    onChange={(event) => setCustomerNotes(event.target.value)}
                    placeholder={vi.orderForm.orderNotesPlaceholder}
                    aria-label={vi.orderForm.orderNotes}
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
                  {vi.orderForm.recordDeposit}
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
                        aria-label={vi.orderForm.deposit}
                        inputMode="decimal"
                        placeholder={(total / 100).toFixed(2)}
                        className="h-9 pl-6 tabular-nums"
                      />
                    </div>
                    <div className="flex rounded-md border border-input p-0.5">
                      {(['cash', 'zelle'] as const).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setDepositMethod(method)}
                          className={cn(
                            'h-8 rounded px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            depositMethod === method
                              ? 'bg-secondary text-foreground'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {vi.methods[method]}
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
            <h2 className="mb-2 text-sm font-semibold">{vi.orderForm.summary}</h2>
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
                  ? vi.orderForm.selectCustomerHint
                  : !items.length
                    ? vi.orderForm.addPortionHint
                    : fulfillment === 'delivery'
                      ? vi.orderForm.enterAddressHint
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
