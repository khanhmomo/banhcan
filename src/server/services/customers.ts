import 'server-only';

import { ObjectId, type Collection, type Filter } from 'mongodb';

import { assertActorRole, type Actor } from '@/server/auth/session';
import { getDb } from '@/server/db/mongo';
import type { CustomerDocument } from '@/server/db/types';
import { conflict, notFound, ServiceError } from '@/server/services/errors';
import { writeAudit } from '@/server/services/audit';
import {
  customerInputSchema,
  normalizePhone,
  normalizeSearchText,
  objectIdSchema,
  updateCustomerInputSchema,
} from '@/server/services/validation';

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function customers(): Promise<Collection<CustomerDocument>> {
  return (await getDb()).collection<CustomerDocument>('customers');
}

function prepareCustomerInput(input: unknown) {
  const parsed = customerInputSchema.parse(input);
  const phoneE164 = normalizePhone(parsed.phone);
  return {
    displayName: parsed.displayName,
    phoneE164,
    searchNormalized: `${normalizeSearchText(parsed.displayName)} ${phoneE164.replace(/\D/g, '')}`,
    savedAddresses: parsed.savedAddresses.map((address) => ({
      ...address,
      id: address.id || crypto.randomUUID(),
      unit: address.unit || undefined,
      notes: address.notes || undefined,
    })),
  };
}

export async function createCustomer(actor: Actor, input: unknown) {
  assertActorRole(actor, ['owner', 'operator']);
  const prepared = prepareCustomerInput(input);
  const db = await getDb();
  const now = new Date();
  const document: Omit<CustomerDocument, '_id'> = {
    ...prepared,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  const result = await (await customers()).insertOne(document as CustomerDocument);
  await writeAudit(db, actor, {
    action: 'customer.create',
    entityType: 'customer',
    entityId: result.insertedId.toString(),
    changedFields: ['displayName', 'phoneE164', 'savedAddresses'],
  });
  return result.insertedId.toString();
}

export async function updateCustomer(actor: Actor, customerIdInput: unknown, input: unknown) {
  assertActorRole(actor, ['owner', 'operator']);
  const customerId = objectIdSchema.parse(customerIdInput);
  const parsed = updateCustomerInputSchema.parse(input);
  const prepared = prepareCustomerInput(parsed);
  const now = new Date();
  const result = await (
    await customers()
  ).updateOne(
    { _id: new ObjectId(customerId), version: parsed.expectedVersion },
    { $set: { ...prepared, updatedAt: now }, $inc: { version: 1 } },
  );
  if (result.matchedCount === 0) {
    const exists = await (
      await customers()
    ).findOne({ _id: new ObjectId(customerId) }, { projection: { _id: 1 } });
    throw exists
      ? conflict('Customer was changed by someone else. Refresh before saving.')
      : notFound('Customer not found');
  }
  await writeAudit(await getDb(), actor, {
    action: 'customer.update',
    entityType: 'customer',
    entityId: customerId,
    changedFields: ['displayName', 'phoneE164', 'savedAddresses'],
  });
}

export async function listCustomers(query = '', limit = 50) {
  const normalized = normalizeSearchText(query);
  const digits = query.replace(/\D/g, '');
  const filter: Filter<CustomerDocument> = query.trim()
    ? {
        $or: [
          { searchNormalized: { $regex: escapeRegExp(normalized), $options: 'i' } },
          ...(digits ? [{ phoneE164: { $regex: escapeRegExp(digits) } }] : []),
        ],
      }
    : {};
  return (await customers())
    .find(filter)
    .sort({ displayName: 1 })
    .limit(Math.min(limit, 100))
    .toArray();
}

export async function getCustomer(customerIdInput: unknown) {
  const customerId = objectIdSchema.parse(customerIdInput);
  const customer = await (await customers()).findOne({ _id: new ObjectId(customerId) });
  if (!customer) throw notFound('Customer not found');
  return customer;
}

export async function requireCustomer(customerId: ObjectId) {
  const customer = await (await customers()).findOne({ _id: customerId });
  if (!customer) throw new ServiceError('Customer not found', 'not_found');
  return customer;
}
