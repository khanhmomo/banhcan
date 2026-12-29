/**
 * Shared menu/item helpers — client-safe, no server dependencies.
 * Standard menu definitions (name/price) live in the seeded products
 * collection; these helpers only define structural constants and the
 * quantity-aware arithmetic every consumer must share.
 */

import { vi } from '@/lib/vi';

export const ACTIVE_SKUS = ['STANDARD', 'TOM_ONLY', 'BO_ONLY', 'PARTY_TRAY', 'FLAN'] as const;
export type ActiveSku = (typeof ACTIVE_SKUS)[number];
export const CUSTOM_SKU = 'CUSTOM' as const;
/** Legacy skus accepted only when round-tripping historical orders. */
export const LEGACY_SKUS = ['TRAY', 'INDIVIDUAL'] as const;

export const FLAN_SKU = 'FLAN' as const;
export const FLAN_PROMOTION = {
  paidUnitsPerTier: 10,
  freeUnitsPerTier: 2,
} as const;

type QuantityFields = {
  quantity?: number;
  promotionFreeQuantity?: number;
  fulfillmentQuantity?: number;
};

/** Line quantity — legacy documents lack the field and are always 1. For
 * promotional products this is the paid quantity, never the free quantity. */
export function itemQuantity(item: { quantity?: number }) {
  return item.quantity ?? 1;
}

/** Free promotional units snapshotted on a line. */
export function itemPromotionFreeQuantity(item: { promotionFreeQuantity?: number }) {
  return item.promotionFreeQuantity ?? 0;
}

/** Physical units the kitchen must prepare and pack. Normal products fall
 * back to their line quantity; promotional lines use their immutable snapshot
 * when present so later menu/promotion changes never rewrite history. */
export function itemFulfillmentQuantity(item: QuantityFields) {
  return item.fulfillmentQuantity ?? itemQuantity(item) + itemPromotionFreeQuantity(item);
}

/** Line total in integer cents: unit price × paid quantity. Promotional
 * units intentionally never contribute to revenue. */
export function lineTotalCents(item: { unitPriceCents: number; quantity?: number }) {
  return item.unitPriceCents * itemQuantity(item);
}

/** Free flans earned for a total paid flan quantity. */
export function flanFreeQuantityForPaid(paidQuantity: number) {
  return (
    Math.floor(paidQuantity / FLAN_PROMOTION.paidUnitsPerTier) *
    FLAN_PROMOTION.freeUnitsPerTier
  );
}

/** Aggregate promotion quantities across every flan line in one order. The
 * calculation is intentionally order-level: multiple lines pool their paid
 * quantities before free units are calculated. */
export function flanPromotionTotals(
  items: Array<{ productSku: string; unitPriceCents?: number; quantity?: number }>,
) {
  const flans = items.filter((item) => item.productSku === FLAN_SKU);
  const paidQuantity = flans.reduce((sum, item) => sum + itemQuantity(item), 0);
  const freeQuantity = flanFreeQuantityForPaid(paidQuantity);
  return {
    paidQuantity,
    freeQuantity,
    fulfillmentQuantity: paidQuantity + freeQuantity,
    subtotalCents: flans.reduce(
      (sum, item) => sum + (item.unitPriceCents ?? 0) * itemQuantity(item),
      0,
    ),
  };
}

/**
 * Deterministically distribute the order-level free flan quantity across
 * flan lines, proportional to each line's paid quantity using largest
 * remainders. The physical free units are fungible; this exists so every
 * line can snapshot a stable fulfillment quantity whose sum exactly matches
 * the order-level promotion.
 */
export function flanFreeAllocationByIndex(
  items: Array<{ productSku: string; quantity?: number }>,
): Map<number, number> {
  const allocations = new Map<number, number>();
  const entries = items
    .map((item, index) => ({ item, index, paid: itemQuantity(item) }))
    .filter((entry) => entry.item.productSku === FLAN_SKU);
  for (const entry of entries) allocations.set(entry.index, 0);
  const paidQuantity = entries.reduce((sum, entry) => sum + entry.paid, 0);
  const freeQuantity = flanFreeQuantityForPaid(paidQuantity);
  if (!entries.length || !paidQuantity || !freeQuantity) return allocations;

  const shares = entries.map((entry, order) => {
    const numerator = entry.paid * freeQuantity;
    const base = Math.floor(numerator / paidQuantity);
    return {
      index: entry.index,
      order,
      base,
      remainder: numerator - base * paidQuantity,
    };
  });
  for (const share of shares) allocations.set(share.index, share.base);
  let remaining = freeQuantity - shares.reduce((sum, share) => sum + share.base, 0);
  const byRemainder = [...shares].sort(
    (a, b) => b.remainder - a.remainder || a.order - b.order,
  );
  for (let position = 0; remaining > 0 && byRemainder.length; position += 1) {
    const share = byRemainder[position % byRemainder.length]!;
    allocations.set(share.index, (allocations.get(share.index) ?? 0) + 1);
    remaining -= 1;
  }
  return allocations;
}

/** Compact display label for one line: "2× Standard". */
export function itemLineLabel(item: { productName: string; quantity?: number }) {
  const quantity = itemQuantity(item);
  return quantity > 1 ? `${quantity}× ${item.productName}` : item.productName;
}

export type ItemSummaryLine = {
  name: string;
  /** Physical fulfillment quantity, including promotional units. */
  quantity: number;
  /** Paid units contributing to revenue. New summaries always populate this;
   * legacy trip snapshots may omit it. */
  paidQuantity?: number;
  /** Promotional units fulfilled free of charge. */
  freeQuantity?: number;
  unitLabel?: string;
};

/** Aggregate items into per-product quantities for summaries, keyed by
 * sku+name+price so distinct custom items never merge misleadingly. Physical
 * quantities include promotional units; paid/free quantities stay separate. */
export function summarizeItemLines(
  items: Array<
    {
      productSku: string;
      productName: string;
      unitPriceCents: number;
      unitLabel?: string;
    } & QuantityFields
  >,
): ItemSummaryLine[] {
  const map = new Map<string, ItemSummaryLine>();
  for (const item of items) {
    const key = `${item.productSku}|${item.productName}|${item.unitPriceCents}|${item.unitLabel ?? ''}`;
    const entry =
      map.get(key) ??
      ({
        name: item.productName,
        quantity: 0,
        paidQuantity: 0,
        freeQuantity: 0,
        unitLabel: item.unitLabel,
      } satisfies ItemSummaryLine);
    entry.quantity += itemFulfillmentQuantity(item);
    entry.paidQuantity = (entry.paidQuantity ?? 0) + itemQuantity(item);
    entry.freeQuantity = (entry.freeQuantity ?? 0) + itemPromotionFreeQuantity(item);
    map.set(key, entry);
  }
  return [...map.values()];
}

/** Merge already-summarized lines across orders or stops. */
export function mergeSummaryLines(lines: ItemSummaryLine[]): ItemSummaryLine[] {
  const map = new Map<string, ItemSummaryLine>();
  for (const line of lines) {
    const key = `${line.name}|${line.unitLabel ?? ''}`;
    const entry =
      map.get(key) ??
      ({
        name: line.name,
        quantity: 0,
        paidQuantity: 0,
        freeQuantity: 0,
        unitLabel: line.unitLabel,
      } satisfies ItemSummaryLine);
    entry.quantity += line.quantity;
    entry.paidQuantity =
      (entry.paidQuantity ?? 0) + (line.paidQuantity ?? line.quantity - (line.freeQuantity ?? 0));
    entry.freeQuantity = (entry.freeQuantity ?? 0) + (line.freeQuantity ?? 0);
    map.set(key, entry);
  }
  return [...map.values()];
}

/** Human-readable fulfillment quantity. Promotional lines keep the paid/free
 * breakdown explicit: "Bánh flan: 12 cái (10 mua + 2 tặng)". */
export function fulfillmentLineLabel(line: {
  name: string;
  quantity: number;
  paidQuantity?: number;
  freeQuantity?: number;
  unitLabel?: string;
}) {
  const freeQuantity = line.freeQuantity ?? 0;
  if (freeQuantity > 0) {
    const paidQuantity = line.paidQuantity ?? line.quantity - freeQuantity;
    return vi.productQuantities.fulfillmentLine(
      line.name,
      line.quantity,
      line.unitLabel,
      paidQuantity,
      freeQuantity,
    );
  }
  return line.quantity > 1 ? `${line.quantity}× ${line.name}` : line.name;
}

/** One-line human summary: "2× Standard · 1× Party Tray". */
export function itemsSummaryText(
  items: Array<
    {
      productSku: string;
      productName: string;
      unitPriceCents: number;
      unitLabel?: string;
    } & QuantityFields
  >,
) {
  return summarizeItemLines(items).map(fulfillmentLineLabel).join(' · ');
}
