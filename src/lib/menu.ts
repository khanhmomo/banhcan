/**
 * Shared menu/item helpers — client-safe, no server dependencies.
 * Standard menu definitions (name/price) live in the seeded products
 * collection; these helpers only define structural constants and the
 * quantity-aware arithmetic every consumer must share.
 */

export const ACTIVE_SKUS = ['STANDARD', 'TOM_ONLY', 'BO_ONLY', 'PARTY_TRAY'] as const;
export type ActiveSku = (typeof ACTIVE_SKUS)[number];
export const CUSTOM_SKU = 'CUSTOM' as const;
/** Legacy skus accepted only when round-tripping historical orders. */
export const LEGACY_SKUS = ['TRAY', 'INDIVIDUAL'] as const;

/** Line quantity — legacy documents lack the field and are always 1. */
export function itemQuantity(item: { quantity?: number }) {
  return item.quantity ?? 1;
}

/** Line total in integer cents: unit price × quantity. */
export function lineTotalCents(item: { unitPriceCents: number; quantity?: number }) {
  return item.unitPriceCents * itemQuantity(item);
}

/** Compact display label for one line: "2× Standard". */
export function itemLineLabel(item: { productName: string; quantity?: number }) {
  const quantity = itemQuantity(item);
  return quantity > 1 ? `${quantity}× ${item.productName}` : item.productName;
}

/** Aggregate items into per-product quantities for summaries, keyed by
 * sku+name+price so distinct custom items never merge misleadingly. */
export function summarizeItemLines(
  items: Array<{ productSku: string; productName: string; unitPriceCents: number; quantity?: number }>,
) {
  const map = new Map<string, { name: string; quantity: number }>();
  for (const item of items) {
    const key = `${item.productSku}|${item.productName}|${item.unitPriceCents}`;
    const entry = map.get(key) ?? { name: item.productName, quantity: 0 };
    entry.quantity += itemQuantity(item);
    map.set(key, entry);
  }
  return [...map.values()];
}

/** One-line human summary: "2× Standard · 1× Party Tray". */
export function itemsSummaryText(
  items: Array<{ productSku: string; productName: string; unitPriceCents: number; quantity?: number }>,
) {
  return summarizeItemLines(items)
    .map((line) => (line.quantity > 1 ? `${line.quantity}× ${line.name}` : line.name))
    .join(' · ');
}
