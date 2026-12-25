import 'server-only';

import { assertActorRole, type Actor } from '@/server/auth/session';
import { getDb } from '@/server/db/mongo';
import type { ProductDocument, ProductSku } from '@/server/db/types';
import { writeAudit } from '@/server/services/audit';
import { notFound } from '@/server/services/errors';
import { centsSchema } from '@/server/services/validation';

export async function listActiveProducts() {
  return (await getDb())
    .collection<ProductDocument>('products')
    .find({ active: true })
    .sort({ defaultPriceCents: -1 })
    .toArray();
}

export async function getProductsBySku() {
  const products = await listActiveProducts();
  return new Map(products.map((product) => [product.sku, product]));
}

export async function updateProductPrice(actor: Actor, sku: ProductSku, priceCentsInput: unknown) {
  assertActorRole(actor, ['owner']);
  const defaultPriceCents = centsSchema.parse(priceCentsInput);
  const now = new Date();
  const result = await (
    await getDb()
  )
    .collection<ProductDocument>('products')
    .updateOne({ sku }, { $set: { defaultPriceCents, updatedAt: now } });
  if (result.matchedCount === 0) throw notFound('Product not found');
  await writeAudit(await getDb(), actor, {
    action: 'product.update_price',
    entityType: 'product',
    entityId: sku,
    changedFields: ['defaultPriceCents'],
  });
}
